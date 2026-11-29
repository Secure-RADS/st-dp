import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { decodeCursor } from "@srads/common/cursor";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { scanAccesses } from "../lib/subjectAccessRows.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("SUBJECT_ACCESS_TABLE");
const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 1_000;

// Service-authority view: one page of access events plus an opaque cursor for the next page.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const parsed = Number(event.queryStringParameters?.limit ?? DEFAULT_LIMIT);
  const limit = Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_LIMIT) : DEFAULT_LIMIT;

  const cursor = event.queryStringParameters?.cursor;
  const exclusiveStartKey = cursor ? decodeCursor(cursor) : undefined;
  if (cursor && !exclusiveStartKey) {
    return jsonResponse(400, { error: "invalid cursor" });
  }

  const { rows, nextCursor } = await scanAccesses(ddb, table, limit, exclusiveStartKey);
  return jsonResponse(200, { dataSubjectId: null, accesses: rows, nextCursor });
};
