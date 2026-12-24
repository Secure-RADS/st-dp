import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { decodeCursor, encodeCursor } from "@srads/common/cursor";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import { scanAccesses } from "@srads/subject-access";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { z } from "zod";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("SUBJECT_ACCESS_TABLE");
const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 1_000;
const limitSchema = z.string().trim().min(1).pipe(z.coerce.number<string>().int().positive());

// Service-authority view: one page of access events plus an opaque cursor for the next page.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const parsed = limitSchema.safeParse(event.queryStringParameters?.limit);
  const limit = parsed.success ? Math.min(parsed.data, MAX_LIMIT) : DEFAULT_LIMIT;

  const cursor = event.queryStringParameters?.cursor;
  const exclusiveStartKey = cursor ? decodeCursor(cursor) : undefined;
  if (cursor && !exclusiveStartKey) {
    return jsonResponse(400, { error: "invalid cursor" });
  }

  // A cursor can decode to an object that is still not a valid table key; DynamoDB rejects that as a ValidationException.
  const page = await scanAccesses(ddb, table, limit, exclusiveStartKey).catch((error: unknown) => {
    if (exclusiveStartKey && error instanceof Error && error.name === "ValidationException") return undefined;
    throw error;
  });
  if (!page) {
    return jsonResponse(400, { error: "invalid cursor" });
  }
  const nextCursor = page.lastKey ? encodeCursor(page.lastKey) : null;
  return jsonResponse(200, { dataSubjectId: null, accesses: page.rows, nextCursor });
};
