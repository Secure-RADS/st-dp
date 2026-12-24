import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SQSClient } from "@aws-sdk/client-sqs";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import { parseSubjectAccessRequest, queueSubjectAccess } from "@srads/common/subject-access";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { requireEnclaveToken } from "../lib/auth.js";

const queue = {
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({})),
  sqs: new SQSClient({}),
  runTable: requiredEnv("SUBJECT_ACCESS_RUN_TABLE"),
  queueUrl: requiredEnv("SUBJECT_ACCESS_QUEUE_URL"),
};

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const request = await parseSubjectAccessRequest(event.body, event.isBase64Encoded);
  if ("error" in request) return jsonResponse(request.statusCode, { error: request.error });

  // sce-unit posts its own attested bearer token, so the access trail can only be written by an attested
  // enclave that read records for its own algorithm.
  const authError = await requireEnclaveToken(event.headers.authorization, request.algorithmId, request.runId);
  if (authError) return jsonResponse(401, { error: authError });

  if ((await queueSubjectAccess(queue, request)) === "conflict") {
    return jsonResponse(409, { error: "a different subject access payload is recorded for this run" });
  }
  return jsonResponse(202, { ok: true, subjects: request.dataSubjectIds.length });
};
