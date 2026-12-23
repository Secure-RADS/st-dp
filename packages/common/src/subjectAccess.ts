import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { z } from "zod";

const SUBJECTS_PER_MESSAGE = 1_000;
// Leaves room in a 1 MiB SQS message for the run fields around the ids.
const MAX_MESSAGE_ID_BYTES = 900_000;
const MAX_BATCH_MESSAGES = 10;
const MAX_BATCH_BYTES = 1_048_576;

// The largest compressed body Lambda accepts (about 210K UUIDs) expands to about 8.1 MB.
const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);
// DynamoDB partition key limit.
const MAX_SUBJECT_ID_LENGTH = 2_048;

const subjectAccessSchema = z.object({
  algorithmId: z.string().min(1),
  runId: z.string().min(1),
  dataSubjectIds: z.array(z.string().min(1).max(MAX_SUBJECT_ID_LENGTH)).min(1),
  timestamp: z.string().min(1),
});
const subjectAccessMessageSchema = subjectAccessSchema.extend({ receivedAt: z.string().min(1) });

export type SubjectAccess = z.infer<typeof subjectAccessSchema>;
export type SubjectAccessMessage = z.infer<typeof subjectAccessMessageSchema>;

export interface SubjectAccessRequest extends SubjectAccess {
  // Identifies the payload a run was logged with, so a resend is told apart from a different payload.
  fingerprint: string;
  // False for a batch from an older EIF, where more batches of the same run can follow.
  wholeRun: boolean;
}

interface RequestError {
  statusCode: 400 | 413;
  error: string;
}

const gunzipAsync = promisify(gunzip);

async function decompress(body: Buffer): Promise<string | RequestError> {
  try {
    return (await gunzipAsync(body, { maxOutputLength: MAX_DECOMPRESSED_BYTES })).toString("utf8");
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_BUFFER_TOO_LARGE") {
      return { statusCode: 400, error: "invalid gzip body" };
    }
    return { statusCode: 413, error: `decompressed body exceeds ${MAX_DECOMPRESSED_BYTES} bytes` };
  }
}

function hashPayload(payload: SubjectAccess): string {
  return createHash("sha256")
    .update(JSON.stringify([payload.algorithmId, payload.runId, payload.timestamp, payload.dataSubjectIds]))
    .digest("hex");
}

export async function parseSubjectAccessRequest(
  body: string | undefined,
  isBase64Encoded: boolean,
): Promise<SubjectAccessRequest | RequestError> {
  const raw = Buffer.from(body ?? "", isBase64Encoded ? "base64" : "utf8");
  const compressed = raw.subarray(0, GZIP_MAGIC.length).equals(GZIP_MAGIC);
  const text = compressed ? await decompress(raw) : raw.toString("utf8");
  if (typeof text !== "string") return text;

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { statusCode: 400, error: "invalid JSON body" };
  }
  const parsed = subjectAccessSchema.safeParse(json);
  if (!parsed.success) return { statusCode: 400, error: parsed.error.issues[0].message };

  const payload = { ...parsed.data, dataSubjectIds: [...new Set(parsed.data.dataSubjectIds)] };
  if (compressed) return { ...payload, fingerprint: hashPayload(payload), wholeRun: true };

  // EIFs built before the single-request client send a run as many uncompressed batches sharing one timestamp.
  if (parsed.data.dataSubjectIds.length > SUBJECTS_PER_MESSAGE) {
    return { statusCode: 413, error: `an uncompressed body carries at most ${SUBJECTS_PER_MESSAGE} dataSubjectIds` };
  }
  return { ...payload, fingerprint: `batched:${payload.timestamp}`, wholeRun: false };
}

function pack(items: string[], maxItems: number, maxBytes: number): string[][] {
  const groups: string[][] = [];
  let bytes = 0;
  for (const item of items) {
    const size = Buffer.byteLength(JSON.stringify(item));
    const current = groups.at(-1);
    if (!current || current.length >= maxItems || bytes + size > maxBytes) {
      groups.push([item]);
      bytes = size;
      continue;
    }
    current.push(item);
    bytes += size;
  }
  return groups;
}

// Splits one run into SQS message bodies, grouped so each group fits a single SendMessageBatch.
export function toMessageBatches(access: SubjectAccess, receivedAt: string): string[][] {
  const { algorithmId, runId, timestamp } = access;
  const messages = pack(access.dataSubjectIds, SUBJECTS_PER_MESSAGE, MAX_MESSAGE_ID_BYTES).map((dataSubjectIds) =>
    JSON.stringify({ algorithmId, runId, timestamp, receivedAt, dataSubjectIds } satisfies SubjectAccessMessage),
  );
  return pack(messages, MAX_BATCH_MESSAGES, MAX_BATCH_BYTES);
}

export function parseSubjectAccessMessage(raw: string): SubjectAccessMessage {
  return subjectAccessMessageSchema.parse(JSON.parse(raw));
}
