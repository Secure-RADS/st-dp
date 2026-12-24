import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { paginateQuery, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { type SubjectAccessRow, toRow } from "./row.js";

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
  lastKey?: Record<string, unknown>;
}

// The access table can hold tens of millions of rows, so a single Lambda cannot scan it. Return one page
// and the key to resume from; the caller pages until lastKey is unset.
export async function scanAccesses(
  ddb: DynamoDBDocumentClient,
  table: string,
  limit: number,
  exclusiveStartKey?: Record<string, unknown>,
): Promise<AccessPage> {
  const result = await ddb.send(
    new ScanCommand({
      TableName: table,
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );
  return {
    rows: (result.Items ?? []).map(toRow),
    lastKey: result.LastEvaluatedKey,
  };
}
