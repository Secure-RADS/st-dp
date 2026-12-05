import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { toCsv } from "@srads/common/csv";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { EVENT_COLUMNS, type EventRow, toRow } from "../lib/csv.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("RUN_LOG_TABLE");

// Exports one algorithm's timeline, optionally narrowed to a single run. Pages through every result so an
// export is never silently truncated; the SK gives a chronological (runId, timestamp) sort for free.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const algorithmId = event.pathParameters?.algorithmId;
  if (!algorithmId) {
    return jsonResponse(400, { error: "missing algorithmId" });
  }
  const runId = event.queryStringParameters?.runId;
  const format = event.queryStringParameters?.format;

  const rows: EventRow[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await ddb.send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: runId ? "AlgorithmId = :a AND begins_with(Sk, :s)" : "AlgorithmId = :a",
        ExpressionAttributeValues: runId ? { ":a": algorithmId, ":s": `${runId}#` } : { ":a": algorithmId },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );
    for (const item of result.Items ?? []) {
      rows.push(toRow(item));
    }
    exclusiveStartKey = result.LastEvaluatedKey;
  } while (exclusiveStartKey);

  if (format === "csv") {
    return { statusCode: 200, headers: { "content-type": "text/csv" }, body: toCsv(rows, EVENT_COLUMNS) };
  }
  return jsonResponse(200, rows);
};
