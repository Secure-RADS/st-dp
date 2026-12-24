import type { SQSClient } from "@aws-sdk/client-sqs";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { type SubjectAccessRequest, toMessageBatches } from "./payload.js";
import { sendBatch } from "./queue.js";
import { getQueuedFingerprint, markRunQueued } from "./runs.js";

export interface SubjectAccessQueue {
  ddb: DynamoDBDocumentClient;
  sqs: SQSClient;
  runTable: string;
  queueUrl: string;
}

// Queues a run once: a repeat of the same payload is accepted without being queued again, a different one conflicts.
export async function queueSubjectAccess(
  { ddb, sqs, runTable, queueUrl }: SubjectAccessQueue,
  request: SubjectAccessRequest,
): Promise<"accepted" | "conflict"> {
  const queued = await getQueuedFingerprint(ddb, runTable, request);
  if (queued) return queued === request.fingerprint ? "accepted" : "conflict";

  const receivedAt = new Date().toISOString();
  await Promise.all(toMessageBatches(request, receivedAt).map((bodies) => sendBatch(sqs, queueUrl, bodies)));
  if (request.fingerprint) await markRunQueued(ddb, runTable, request, request.fingerprint);
  return "accepted";
}
