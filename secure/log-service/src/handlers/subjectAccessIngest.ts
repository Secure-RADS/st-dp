import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { retryAsync } from "ts-retry";
import { requireEnclaveToken } from "../lib/auth.js";
import { parseSubjectAccessBody, toItem } from "../lib/subjectAccess.js";
import { hasExistingAccess } from "../lib/subjectAccessDuplicates.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("SUBJECT_ACCESS_TABLE");

// DynamoDB BatchWriteItem accepts at most 25 items per request, so oversized batches are chunked.
const CHUNK = 25;
const MAX_TRY = 7;
const BASE_DELAY_MS = 50;

function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

// Throttled writes come back as UnprocessedItems, not a rejection; only those are re-sent, with jittered
// exponential backoff as AWS recommends, so a burst of concurrent ingests drains instead of failing.
async function writeItems(items: Record<string, unknown>[]): Promise<void> {
  let pending = items;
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

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "");
  } catch {
    return jsonResponse(400, { error: "invalid JSON body" });
  }

  const parsed = parseSubjectAccessBody(body);
  if ("error" in parsed) return jsonResponse(400, { error: parsed.error });

  // sce-unit posts its own attested bearer token, so the access trail can only be written by an attested
  // enclave that read records for its own algorithm.
  const authError = await requireEnclaveToken(event.headers.authorization, parsed.algorithmId, parsed.runId);
  if (authError) return jsonResponse(401, { error: authError });

  const dataSubjectIds = [...new Set(parsed.dataSubjectIds)];
  if (await hasExistingAccess(ddb, table, parsed.algorithmId, parsed.runId, dataSubjectIds)) {
    return jsonResponse(409, { error: "subject access already recorded for this run" });
  }

  // A DS-keyed subject-access row per data subject; the sort key is (timestamp, algorithmId, runId).
  // BatchWrite takes WriteRequests, not bare items: the document client only marshals PutRequest.Item.
  const items = dataSubjectIds.map((dataSubjectId) => ({
    PutRequest: {
      Item: toItem({
        dataSubjectId,
        algorithmId: parsed.algorithmId,
        runId: parsed.runId,
        timestamp: parsed.timestamp,
        receivedAt: parsed.receivedAt,
      }),
    },
  }));

  // Write every 25-item chunk concurrently (DynamoDB caps one BatchWrite request at 25).
  await Promise.all(chunk(items, CHUNK).map(writeItems));
  return jsonResponse(202, { ok: true, subjects: items.length });
};
