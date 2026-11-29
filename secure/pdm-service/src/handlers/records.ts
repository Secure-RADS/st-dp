import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { CostPhase, costEvent, recordRequest } from "@srads/common/cost";
import { decodeCursor, encodeCursor } from "@srads/common/cursor";
import { ifTableExists, withThrottleRetry } from "@srads/common/dynamo";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import { isAlgorithmId } from "@srads/common/ids";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { verifyAccessToken } from "../lib/jwt.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const tablePrefix = requiredEnv("PDM_TABLE_PREFIX");

const PAGE_SIZE = 500;

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const startedAt = process.hrtime.bigint();
  const authorization = event.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse(401, { error: "missing bearer token" });
  }
  const token = authorization.slice("Bearer ".length);

  const validation = await verifyAccessToken(token);
  if (!validation) {
    return jsonResponse(401, { error: "invalid token" });
  }
  if (!isAlgorithmId(validation.algorithmId)) {
    return jsonResponse(401, { error: "invalid token" });
  }
  const runId = validation.runId;

  let exclusiveStartKey: Record<string, unknown> | undefined;
  const cursor = event.queryStringParameters?.cursor;
  if (cursor) {
    exclusiveStartKey = decodeCursor(cursor);
    if (!exclusiveStartKey) {
      return jsonResponse(400, { error: "invalid cursor" });
    }
  }

  const result = await ifTableExists(
    withThrottleRetry(() =>
      ddb.send(
        new QueryCommand({
          TableName: `${tablePrefix}-${validation.algorithmId}`,
          KeyConditionExpression: "AlgorithmId = :a",
          ExpressionAttributeValues: { ":a": validation.algorithmId },
          Limit: PAGE_SIZE,
          ExclusiveStartKey: exclusiveStartKey,
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    ),
  );
  if (!result) {
    return jsonResponse(404, { error: "algorithm not found" });
  }
  await costEvent(
    validation.algorithmId,
    runId,
    CostPhase.Execution,
    "dynamodb",
    "read-capacity",
    result.ConsumedCapacity?.CapacityUnits ?? 0,
  );

  // A standalone list aligned with `records`; the enclave assembles the DSAR trail from it and posts after a
  // successful DC app run. Record objects stay {recordId, data}, so the DC app never sees subject ids.
  const items = result.Items ?? [];
  const records = items.map((item) => ({ recordId: item.RecordId, data: item.Data }));
  const dataSubjectIds = items.map((item) => (typeof item.DataSubjectId === "string" ? item.DataSubjectId : ""));
  const nextCursor = result.LastEvaluatedKey ? encodeCursor(result.LastEvaluatedKey) : null;

  await recordRequest(validation.algorithmId, runId, CostPhase.Execution, startedAt);
  return jsonResponse(200, { algorithmId: validation.algorithmId, records, dataSubjectIds, nextCursor });
};
