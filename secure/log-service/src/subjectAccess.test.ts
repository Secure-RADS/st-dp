import { beforeEach, describe, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, SQSBatchResponse, SQSEvent } from "aws-lambda";

process.env.AWS_REGION = "eu-west-1";
process.env.SUBJECT_ACCESS_TABLE = "access";
process.env.SUBJECT_ACCESS_RUN_TABLE = "runs";
process.env.SUBJECT_ACCESS_QUEUE_URL = "https://sqs.test/queue";

mock.module("./lib/jwt.js", () => ({
  verifyAccessToken: async (token: string) =>
    token === "attested" ? { algorithmId: "algorithm", runId: "run" } : null,
}));

interface BatchEntry {
  Id: string;
  MessageBody: string;
}
type Row = Record<string, string>;
type WriteRequest = { PutRequest: { Item: Row } };

const runs = new Map<string, { Fingerprint: string; ReceivedAt: string }>();
const rows = new Map<string, Row>();
let queued: string[] = [];
let batches: BatchEntry[][] = [];
let failEntry: (body: string) => boolean = () => false;
let throttle: (requests: WriteRequest[]) => WriteRequest[] = () => [];

const { SQSClient } = await import("@aws-sdk/client-sqs");
const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");

SQSClient.prototype.send = mock(async ({ input }: { input: { Entries: BatchEntry[] } }) => {
  batches.push(input.Entries);
  const failed = input.Entries.filter((entry) => failEntry(entry.MessageBody));
  queued.push(...input.Entries.filter((entry) => !failed.includes(entry)).map((entry) => entry.MessageBody));
  return { Failed: failed.map(({ Id }) => ({ Id, Code: "InternalError", SenderFault: false })) };
}) as never;

function claim(input: { Key: Row; ExpressionAttributeValues: Row }) {
  const key = JSON.stringify(input.Key);
  const fingerprint = input.ExpressionAttributeValues[":fingerprint"];
  const existing = runs.get(key);
  if (existing && existing.Fingerprint !== fingerprint) {
    throw Object.assign(new Error("condition failed"), { name: "ConditionalCheckFailedException" });
  }
  const run = existing ?? { Fingerprint: fingerprint, ReceivedAt: input.ExpressionAttributeValues[":receivedAt"] };
  runs.set(key, run);
  return { Attributes: run };
}

DynamoDBDocumentClient.prototype.send = mock(async ({ input }: { input: never }) => {
  if ("Key" in input) return claim(input);
  const requests = (input as { RequestItems: { access: WriteRequest[] } }).RequestItems.access;
  const unprocessed = throttle(requests);
  for (const request of requests.filter((candidate) => !unprocessed.includes(candidate))) {
    const { Item } = request.PutRequest;
    rows.set(`${Item.DataSubjectId}|${Item.Sk}`, Item);
  }
  return { UnprocessedItems: unprocessed.length > 0 ? { access: unprocessed } : {} };
}) as never;

const { handler: ingest } = await import("./handlers/subjectAccessIngest.js");
const { handler: worker } = await import("./handlers/subjectAccessWorker.js");

const TIMESTAMP = "2026-12-22T10:00:00.123456789Z";
const RUN = { algorithmId: "algorithm", runId: "run", timestamp: TIMESTAMP };

async function send(event: Partial<APIGatewayProxyEventV2>) {
  const headers = { authorization: "Bearer attested" };
  return (await ingest(
    { headers, ...event } as APIGatewayProxyEventV2,
    {} as never,
    () => {},
  )) as APIGatewayProxyStructuredResultV2;
}

const sendGzip = (payload: unknown) =>
  send({ body: gzipSync(JSON.stringify(payload)).toString("base64"), isBase64Encoded: true });
const sendPlain = (payload: unknown) => send({ body: JSON.stringify(payload), isBase64Encoded: false });

async function deliver(bodies: string[]) {
  const Records = bodies.map((body, index) => ({ messageId: String(index), body }));
  return (await worker({ Records } as SQSEvent, {} as never, () => {})) as SQSBatchResponse;
}

const ids = (count: number) => Array.from({ length: count }, () => randomUUID());

beforeEach(() => {
  runs.clear();
  rows.clear();
  queued = [];
  batches = [];
  failEntry = () => false;
  throttle = () => [];
});

describe("ingest", () => {
  test("150K ids round-trip through gzip, 1,000-id messages, and the worker", async () => {
    const dataSubjectIds = ids(150_000);
    expect(await sendGzip({ ...RUN, dataSubjectIds })).toMatchObject({ statusCode: 202 });

    expect(queued).toHaveLength(150);
    for (const batch of batches) {
      expect(batch.length).toBeLessThanOrEqual(10);
      expect(batch.reduce((sum, entry) => sum + Buffer.byteLength(entry.MessageBody), 0)).toBeLessThan(1_048_576);
    }
    expect(await deliver(queued)).toEqual({ batchItemFailures: [] });
    expect(new Set([...rows.values()].map((row) => row.DataSubjectId))).toEqual(new Set(dataSubjectIds));
    expect(rows.values().next().value).toEqual({
      DataSubjectId: dataSubjectIds[0],
      Sk: `${TIMESTAMP}#algorithm#run`,
      AlgorithmId: "algorithm",
      RunId: "run",
      Timestamp: TIMESTAMP,
      ReceivedAt: expect.any(String),
    });
  });

  test("long ids still fit SQS message and batch limits", async () => {
    const dataSubjectIds = Array.from({ length: 3_000 }, (_, i) => String(i).padStart(2_048, "x"));
    expect(await sendGzip({ ...RUN, dataSubjectIds })).toMatchObject({ statusCode: 202 });
    for (const batch of batches) {
      expect(batch.reduce((sum, entry) => sum + Buffer.byteLength(entry.MessageBody), 0)).toBeLessThan(1_048_576);
    }
    expect(queued.flatMap((body) => JSON.parse(body).dataSubjectIds)).toHaveLength(3_000);
  });

  test("a resend of the same payload succeeds and rewrites identical rows", async () => {
    const payload = { ...RUN, dataSubjectIds: ids(1_500) };
    await sendGzip(payload);
    await deliver(queued);
    const before = new Map(rows);

    await Bun.sleep(2);
    expect(await sendGzip(payload)).toMatchObject({ statusCode: 202 });
    await deliver(queued);
    expect(rows).toEqual(before);
  });

  test("a different payload for the same run returns 409 and queues nothing", async () => {
    await sendGzip({ ...RUN, dataSubjectIds: ["a"] });
    queued = [];
    expect(await sendGzip({ ...RUN, dataSubjectIds: ["b"] })).toMatchObject({ statusCode: 409 });
    expect(await sendGzip({ ...RUN, timestamp: "later", dataSubjectIds: ["a"] })).toMatchObject({ statusCode: 409 });
    expect(queued).toEqual([]);
  });

  test("re-sends only the entries SQS reports as failed", async () => {
    let failures = 1;
    failEntry = (body) => body.includes('"subject-1500"') && failures-- > 0;
    const dataSubjectIds = Array.from({ length: 3_000 }, (_, i) => `subject-${i}`);
    expect(await sendGzip({ ...RUN, dataSubjectIds })).toMatchObject({ statusCode: 202 });
    expect(batches.map((batch) => batch.length)).toEqual([3, 1]);
    expect(queued).toHaveLength(3);
  });

  test("a partial enqueue failure is not a 202, and the same payload can be sent again", async () => {
    failEntry = (body) => body.includes('"subject-1500"');
    const payload = { ...RUN, dataSubjectIds: Array.from({ length: 3_000 }, (_, i) => `subject-${i}`) };
    await expect(sendGzip(payload)).rejects.toThrow("1 subject-access messages not queued");

    failEntry = () => false;
    expect(await sendGzip(payload)).toMatchObject({ statusCode: 202 });
    await deliver(queued);
    expect(rows.size).toBe(3_000);
  });

  test("uncompressed batches from older EIFs share a run, but a later repeat returns 409", async () => {
    expect(await sendPlain({ ...RUN, dataSubjectIds: ids(1_000) })).toMatchObject({ statusCode: 202 });
    expect(await sendPlain({ ...RUN, dataSubjectIds: ids(1_000) })).toMatchObject({ statusCode: 202 });
    await deliver(queued);
    expect(rows.size).toBe(2_000);
    expect(await sendPlain({ ...RUN, timestamp: "later", dataSubjectIds: ids(1) })).toMatchObject({ statusCode: 409 });
  });

  test.each([
    ["corrupt gzip", { body: Buffer.from([0x1f, 0x8b, 0, 0]).toString("base64"), isBase64Encoded: true }, 400],
    ["gzip mangled into text", { body: gzipSync("{}").toString("utf8"), isBase64Encoded: false }, 400],
    ["invalid JSON", { body: "{", isBase64Encoded: false }, 400],
    ["no ids", { body: JSON.stringify({ ...RUN, dataSubjectIds: [] }), isBase64Encoded: false }, 400],
    ["a zip bomb", { body: gzipSync(Buffer.alloc(17 << 20, " ")).toString("base64"), isBase64Encoded: true }, 413],
    [
      "1,001 uncompressed ids",
      { body: JSON.stringify({ ...RUN, dataSubjectIds: ids(1_001) }), isBase64Encoded: false },
      413,
    ],
  ])("rejects %s", async (_name, event, statusCode) => {
    expect(await send(event)).toMatchObject({ statusCode });
    expect(runs.size).toBe(0);
  });

  test.each([
    ["an unverified token", RUN, { authorization: "Bearer forged" }],
    ["another run's token", { ...RUN, runId: "other" }, { authorization: "Bearer attested" }],
  ])("rejects %s before claiming the run", async (_name, run, headers) => {
    const body = JSON.stringify({ ...run, dataSubjectIds: ["a"] });
    expect(await send({ body, isBase64Encoded: false, headers })).toMatchObject({ statusCode: 401 });
    expect(runs.size).toBe(0);
  });
});

describe("worker", () => {
  const message = (dataSubjectIds: string[]) => JSON.stringify({ ...RUN, receivedAt: "received", dataSubjectIds });

  test("retries only UnprocessedItems", async () => {
    let throttled = 0;
    throttle = (requests) => (throttled++ === 0 ? requests.slice(0, 5) : []);
    expect(await deliver([message(ids(25))])).toEqual({ batchItemFailures: [] });
    expect(rows.size).toBe(25);
    expect(throttled).toBe(2);
  });

  test("reports only the failed message, and a redelivery completes it", async () => {
    const bodies = [message(["good"]), "not json", message(["throttled"])];
    throttle = (requests) => requests.filter((request) => request.PutRequest.Item.DataSubjectId === "throttled");
    expect(await deliver(bodies)).toEqual({ batchItemFailures: [{ itemIdentifier: "1" }, { itemIdentifier: "2" }] });
    expect(rows.size).toBe(1);

    throttle = () => [];
    await deliver([bodies[0], bodies[2]]);
    expect(rows.size).toBe(2);
  }, 20_000);
});
