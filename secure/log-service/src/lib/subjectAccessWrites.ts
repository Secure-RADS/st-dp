import { BatchWriteCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { SubjectAccessMessage } from "@srads/common/subject-access";
import { retryAsync } from "ts-retry";
import { toItem } from "./subjectAccess.js";

// DynamoDB BatchWriteItem accepts at most 25 items per request.
const CHUNK = 25;
const MAX_TRY = 7;
const BASE_DELAY_MS = 50;

// Throttled writes come back as UnprocessedItems, not a rejection; only those are re-sent, with jittered
// exponential backoff as AWS recommends.
async function writeItems(
  ddb: DynamoDBDocumentClient,
  table: string,
  items: { PutRequest: { Item: Record<string, unknown> } }[],
): Promise<void> {
  let pending: Record<string, unknown>[] = items;
  await retryAsync(
    async () => {
      const out = await ddb.send(new BatchWriteCommand({ RequestItems: { [table]: pending } }));
      pending = out.UnprocessedItems?.[table] ?? [];
      if (pending.length > 0) {
        throw new Error(`${pending.length} unprocessed subject-access items`);
      }
    },
    { maxTry: MAX_TRY, delay: ({ currentTry }) => Math.random() * BASE_DELAY_MS * 2 ** currentTry },
  );
}

export async function writeAccesses(
  ddb: DynamoDBDocumentClient,
  table: string,
  { dataSubjectIds, ...run }: SubjectAccessMessage,
): Promise<void> {
  const items = dataSubjectIds.map((dataSubjectId) => ({ PutRequest: { Item: toItem({ ...run, dataSubjectId }) } }));
  // Sequential on purpose: the chunk rate times the worker's maximumConcurrency is what paces table writes.
  for (let i = 0; i < items.length; i += CHUNK) {
    await writeItems(ddb, table, items.slice(i, i + CHUNK));
  }
}
