import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { toCsv } from "@srads/common/csv";
import { decodeCursor, encodeCursor } from "@srads/common/cursor";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { COST_COLUMNS, csvHeaders, toRow } from "../lib/csv.js";
import { PAGE_SIZE } from "../lib/paging.js";
import { PRICE_AS_OF, PRICE_REGION } from "../lib/prices.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("COST_TABLE");

// Cursor paging keeps large algorithm histories below API Gateway's response-size limit.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const algorithmId = event.pathParameters?.algorithmId;
  if (!algorithmId) {
    return jsonResponse(400, { error: "missing algorithmId" });
  }
  const runId = event.queryStringParameters?.runId;
  const format = event.queryStringParameters?.format;

  let exclusiveStartKey: Record<string, unknown> | undefined;
  const cursor = event.queryStringParameters?.cursor;
  if (cursor) {
    exclusiveStartKey = decodeCursor(cursor);
    if (!exclusiveStartKey) {
      return jsonResponse(400, { error: "invalid cursor" });
    }
  }

  const result = await ddb.send(
    new QueryCommand({
      TableName: table,
      KeyConditionExpression: runId ? "AlgorithmId = :a AND begins_with(Sk, :s)" : "AlgorithmId = :a",
      ExpressionAttributeValues: runId ? { ":a": algorithmId, ":s": `${runId}#` } : { ":a": algorithmId },
      Limit: PAGE_SIZE,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );
  const rows = (result.Items ?? []).map(toRow);
  const nextCursor = result.LastEvaluatedKey ? encodeCursor(result.LastEvaluatedKey) : null;

  if (format === "csv") {
    return { statusCode: 200, headers: csvHeaders(nextCursor), body: toCsv(rows, COST_COLUMNS) };
  }

  const totalUsd = rows.reduce((sum, row) => sum + row.costUsd, 0);
  return jsonResponse(200, {
    algorithmId,
    runId: runId ?? null,
    priceRegion: PRICE_REGION,
    priceAsOf: PRICE_AS_OF,
    totalUsd,
    events: rows,
    nextCursor,
  });
};
