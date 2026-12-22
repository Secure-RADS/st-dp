# log-service

Serverless Framework v4, TypeScript. Stores the data-subject access trail for the rads baseline: one row per `(DataSubjectId, algorithm, run)` recorded after a successful app run.

Run and debug events live in [`../telemetry-service`](../telemetry-service).

## Endpoints

- `POST /subject-access` - the executor posts the data subjects of one run after the DC app produced a result. Returns `202` once the run is queued and `409` if a different payload is already recorded for it.
- `GET /subject-access/{dataSubjectId}` - one data subject's chronological access entries as a key query.
- `GET /subject-access` - a cursor-paginated view over all access events for the authority dashboard. `?limit=` caps at 1000 (default 500); pass the returned `nextCursor` as `?cursor=` until it is `null`. Scan order is not chronological.

## Ingest and queue

The body is gzip-compressed JSON, `{algorithmId, runId, dataSubjectIds, timestamp}`, sent as `Content-Type: application/gzip` with every data subject of the run in one request. HTTP APIs base64-encode a body by content type, and the handler decodes and decompresses it.

The ids are split into SQS messages of up to 1,000 and sent with `SendMessageBatch`. Entries SQS reports as `Failed` are re-sent. The handler returns `202` only once every message is queued, so rows appear shortly after the run rather than before it ends. A 150K-subject run took about 20 to 30 s to drain.

`subjectAccessWorker` consumes the queue and writes the rows in 25-item `BatchWriteItem` chunks, re-sending `UnprocessedItems` with backoff. It runs with `batchSize` 2, `maximumConcurrency` 2, `ReportBatchItemFailures`, a 60 s timeout, and a 360 s visibility timeout. Chunks are written in sequence, so concurrency is what paces table writes. Two workers wrote about 7,800 rows/s without throttling on a table that had already seen that load. A new on-demand table starts at 4,000 writes/s, so expect some backoff there.

After 5 receives a message moves to the dead-letter queue, which keeps it for 14 days. No alarm watches that queue. Check the `SubjectAccessDeadLetterQueueUrl` stack output, then redrive the messages once the cause is fixed.

### Repeat requests

Each run has one marker in `SubjectAccessRunTable`, keyed `(AlgorithmId, RunId)`, holding a hash of the payload and the first `receivedAt`. A different payload for the same run returns `409`. The same payload always queues again and overwrites identical rows, so a resend is safe after a failed enqueue or a lost response. A marker alone does not prove the rows were written.

### Limits

| Limit | Value |
| --- | --- |
| Compressed body | 4.5 MB, about 210K UUIDs. Base64 brings it to Lambda's 6 MB request limit. The client refuses a larger body and reports `subject-access-failed`. |
| Decompressed body | 16 MiB, `413` above it |
| Uncompressed body | 1,000 ids, `413` above it |

Uncompressed JSON is still accepted for a `rads-host-tools` binary older than the single-request client, which sends batches of 1,000. Those batches share one timestamp, which is what ties them to the run.

## Key model

Partition key `DataSubjectId`, sort key `Sk = <timestamp>#<algorithmId>#<runId>`, so a data-subject lookup is a key query rather than a scan. Every part comes from the payload, so an SQS redelivery overwrites an identical row.

## Deploy

```sh
bun install
bunx serverless deploy \
  --param="domainName=log.r.secure-rads.org" --param="certificateArn=$LOG_CERT_ARN"
```

Point the hostname at the stack output `ApiRegionalDomainName` with a DNS-only record.
