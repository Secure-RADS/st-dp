import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { toCsv } from "@srads/common/csv";
import { decodeCursor, encodeCursor } from "@srads/common/cursor";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { COST_COLUMNS, csvHeaders, toRow } from "../lib/csv.js";
import { PAGE_SIZE } from "../lib/paging.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("COST_TABLE");

// Cursor paging keeps full-table exports below API Gateway's response-size limit.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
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
    new ScanCommand({ TableName: table, Limit: PAGE_SIZE, ExclusiveStartKey: exclusiveStartKey }),
  );
  const rows = (result.Items ?? []).map(toRow);
  const nextCursor = result.LastEvaluatedKey ? encodeCursor(result.LastEvaluatedKey) : null;

  if (format === "csv") {
    return { statusCode: 200, headers: csvHeaders(nextCursor), body: toCsv(rows, COST_COLUMNS) };
  }
  return jsonResponse(200, { events: rows, nextCursor });
};
