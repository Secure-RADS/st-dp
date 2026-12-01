import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { paginateQuery, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { decodeCursor, encodeCursor } from "@srads/common/cursor";
import { type SubjectAccessRow, toRow } from "./subjectAccess.js";

export async function queryAccesses(
  ddb: DynamoDBDocumentClient,
  table: string,
  dataSubjectId: string,
): Promise<SubjectAccessRow[]> {
  const rows: SubjectAccessRow[] = [];
  const pages = paginateQuery(
    { client: ddb },
    {
      TableName: table,
      KeyConditionExpression: "DataSubjectId = :s",
      ExpressionAttributeValues: { ":s": dataSubjectId },
    },
  );
  for await (const page of pages) {
    for (const item of page.Items ?? []) rows.push(toRow(item));
  }
  return rows;
}

export interface AccessPage {
  rows: SubjectAccessRow[];
  nextCursor: string | null;
}

// The access table can hold tens of millions of rows, so a single Lambda cannot scan it. Return one page
// and an opaque cursor for the next; the caller pages until nextCursor is null.
export async function scanAccesses(
  ddb: DynamoDBDocumentClient,
  table: string,
  limit: number,
  cursor?: string,
): Promise<AccessPage> {
  const exclusiveStartKey = cursor ? decodeCursor(cursor) : undefined;
  if (cursor && !exclusiveStartKey) {
    throw new Error("cursor must encode an object");
  }
  const result = await ddb.send(
    new ScanCommand({
      TableName: table,
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );
  return {
    rows: (result.Items ?? []).map(toRow),
    nextCursor: result.LastEvaluatedKey ? encodeCursor(result.LastEvaluatedKey) : null,
  };
}
