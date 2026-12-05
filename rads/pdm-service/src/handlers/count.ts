import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { CostPhase, costEvent, recordRequest } from "@srads/common/cost";
import { ifTableExists, withThrottleRetry } from "@srads/common/dynamo";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import { isAlgorithmId } from "@srads/common/ids";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { z } from "zod";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const tablePrefix = requiredEnv("PDM_TABLE_PREFIX");
const sizeSchema = z.string().trim().min(1).pipe(z.coerce.number<string>().int().positive());

async function countRecords(algorithmId: string, atLeast: number | undefined) {
  let count = 0;
  let readCapacityUnits = 0;
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const page = await withThrottleRetry(() =>
      ddb.send(
        new QueryCommand({
          TableName: `${tablePrefix}-${algorithmId}`,
          KeyConditionExpression: "AlgorithmId = :a",
          ExpressionAttributeValues: { ":a": algorithmId },
          Select: "COUNT",
          ExclusiveStartKey: exclusiveStartKey,
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    count += page.Count ?? 0;
    readCapacityUnits += page.ConsumedCapacity?.CapacityUnits ?? 0;
    if (atLeast !== undefined && count >= atLeast) break;
    exclusiveStartKey = page.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);
  return { count, readCapacityUnits };
}

// Metadata-only count used by execution-service's size check. When `size` is set the count may stop early and
// be a lower bound; callers only need to know whether at least that many records exist.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const startedAt = process.hrtime.bigint();
  const algorithmId = event.queryStringParameters?.algorithmId;
  if (!algorithmId) {
    return jsonResponse(400, { error: "missing algorithmId" });
  }
  if (!isAlgorithmId(algorithmId)) {
    return jsonResponse(400, { error: "invalid algorithmId" });
  }

  const size = event.queryStringParameters?.size;
  let atLeast: number | undefined;
  if (size !== undefined) {
    const parsed = sizeSchema.safeParse(size);
    if (!parsed.success) {
      return jsonResponse(400, { error: "invalid size" });
    }
    atLeast = parsed.data;
  }

  const runId = event.headers["x-run-id"] ?? "";
  const counted = await ifTableExists(countRecords(algorithmId, atLeast));
  if (!counted) {
    return jsonResponse(404, { error: "algorithm not found" });
  }

  await costEvent(algorithmId, runId, CostPhase.Execution, "dynamodb", "read-capacity", counted.readCapacityUnits);
  await recordRequest(algorithmId, runId, CostPhase.Execution, startedAt);
  return jsonResponse(200, { algorithmId, count: counted.count });
};
