import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SQSClient } from "@aws-sdk/client-sqs";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { parseSubjectAccessRequest, toMessageBatches } from "../lib/subjectAccessPayload.js";
import { sendBatch } from "../lib/subjectAccessQueue.js";
import { getQueuedFingerprint, markRunQueued } from "../lib/subjectAccessRuns.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sqs = new SQSClient({});
const runTable = requiredEnv("SUBJECT_ACCESS_RUN_TABLE");
const queueUrl = requiredEnv("SUBJECT_ACCESS_QUEUE_URL");

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const request = await parseSubjectAccessRequest(event.body, event.isBase64Encoded);
  if ("error" in request) return jsonResponse(request.statusCode, { error: request.error });

  const accepted = jsonResponse(202, { ok: true, subjects: request.dataSubjectIds.length });
  const queued = await getQueuedFingerprint(ddb, runTable, request);
  if (queued === request.fingerprint) return accepted;
  if (queued) return jsonResponse(409, { error: "a different subject access payload is recorded for this run" });

  const receivedAt = new Date().toISOString();
  await Promise.all(toMessageBatches(request, receivedAt).map((bodies) => sendBatch(sqs, queueUrl, bodies)));
  await markRunQueued(ddb, runTable, request, request.fingerprint);
  return accepted;
};
