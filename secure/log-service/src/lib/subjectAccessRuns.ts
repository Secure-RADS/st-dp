import { type DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { SubjectAccessRequest } from "@srads/common/subject-access";

interface RunClaim {
  receivedAt: string;
  queued: boolean;
}

// Binds a run to the first payload logged for it. Returns undefined when a different payload holds the run.
export async function claimRun(
  ddb: DynamoDBDocumentClient,
  table: string,
  request: SubjectAccessRequest,
): Promise<RunClaim | undefined> {
  try {
    const { Attributes } = await ddb.send(
      new UpdateCommand({
        TableName: table,
        Key: { AlgorithmId: request.algorithmId, RunId: request.runId },
        UpdateExpression: "SET Fingerprint = :fingerprint, ReceivedAt = if_not_exists(ReceivedAt, :receivedAt)",
        ConditionExpression: "attribute_not_exists(RunId) OR Fingerprint = :fingerprint",
        ExpressionAttributeValues: { ":fingerprint": request.fingerprint, ":receivedAt": new Date().toISOString() },
        ReturnValues: "ALL_NEW",
      }),
    );
    return { receivedAt: Attributes?.ReceivedAt as string, queued: Attributes?.QueuedAt !== undefined };
  } catch (error) {
    if ((error as Error).name === "ConditionalCheckFailedException") return undefined;
    throw error;
  }
}

// Written only after every message is queued, so a resend after a partial enqueue still completes the run.
export async function markRunQueued(
  ddb: DynamoDBDocumentClient,
  table: string,
  { algorithmId, runId }: SubjectAccessRequest,
): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: table,
      Key: { AlgorithmId: algorithmId, RunId: runId },
      UpdateExpression: "SET QueuedAt = :queuedAt",
      ExpressionAttributeValues: { ":queuedAt": new Date().toISOString() },
    }),
  );
}
