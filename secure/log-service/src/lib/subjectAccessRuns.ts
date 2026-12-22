import { type DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { SubjectAccessRequest } from "@srads/common/subject-access";

// Binds a run to the first payload logged for it and returns the run's receivedAt, or undefined when a different
// payload holds the run. The marker does not mean the messages were queued: the same payload always passes, so a
// resend after a failed enqueue or a lost response queues every message again.
export async function claimRun(
  ddb: DynamoDBDocumentClient,
  table: string,
  request: SubjectAccessRequest,
): Promise<string | undefined> {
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
    return Attributes?.ReceivedAt as string;
  } catch (error) {
    if ((error as Error).name === "ConditionalCheckFailedException") return undefined;
    throw error;
  }
}
