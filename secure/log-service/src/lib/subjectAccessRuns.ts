import { type DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import type { SubjectAccess } from "@srads/common/subject-access";

export async function getQueuedFingerprint(
  ddb: DynamoDBDocumentClient,
  table: string,
  { algorithmId, runId }: SubjectAccess,
): Promise<string | undefined> {
  const { Item } = await ddb.send(
    new GetCommand({ TableName: table, Key: { AlgorithmId: algorithmId, RunId: runId }, ConsistentRead: true }),
  );
  return Item?.Fingerprint;
}

// Written only after every message is queued, so a run without a marker can always be sent again.
export async function markRunQueued(
  ddb: DynamoDBDocumentClient,
  table: string,
  { algorithmId, runId }: SubjectAccess,
  fingerprint: string,
): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: table,
      Item: { AlgorithmId: algorithmId, RunId: runId, Fingerprint: fingerprint, QueuedAt: new Date().toISOString() },
    }),
  );
}
