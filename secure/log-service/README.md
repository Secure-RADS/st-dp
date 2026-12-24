# log-service

Serverless Framework v4, TypeScript. Stores the data-subject access trail: one row per `(DataSubjectId, algorithm, run)` recorded after a successful DC app run. This is the store that answers data-subject and supervisory-authority access queries.

Run, build, and debug events live in [`../telemetry-service`](../telemetry-service). Log Service accepts no timeline events and has no mTLS domain.

## Endpoints

The public domain carries the subject-access write and read paths:

- `POST /subject-access` - sce-unit posts the data subjects of one run after a successful DC app run, using the ids PDM returned for that run. The bearer token is verified, so only an attested enclave can write its own algorithm's trail. Returns `202` once the run is queued and `409` if a different payload is already queued for it.
- `GET /subject-access/{dataSubjectId}` - one data subject's chronological access entries as a key query.
- `GET /subject-access` - a cursor-paginated view over all access events for the authority dashboard. `?limit=` caps at 1000 (default 500); pass the returned `nextCursor` as `?cursor=` until it is `null`. Scan order is not chronological.

## Ingest and queue

Parsing, queueing, and table access live in [`../../packages/common/src/subject-access`](../../packages/common/src/subject-access), shared with the rads log-service.

The body is gzip-compressed JSON, `{algorithmId, runId, dataSubjectIds, timestamp}`, sent as `Content-Type: application/gzip` with every data subject of the run in one request. HTTP APIs base64-encode a body by content type, and the handler decodes and decompresses it.

The ids are split into SQS messages of up to 1,000 and sent with `SendMessageBatch`. Entries SQS reports as `Failed` are re-sent. The handler returns `202` only once every message is queued, so rows appear shortly after the run rather than before it ends. A 150K-subject run took about 20 to 30 s to drain.

`subjectAccessWorker` consumes the queue and writes the rows in 25-item `BatchWriteItem` chunks, re-sending `UnprocessedItems` with backoff. It runs with `batchSize` 2, `maximumConcurrency` 2, `ReportBatchItemFailures`, a 60 s timeout, and a 360 s visibility timeout. Chunks are written in sequence, so concurrency is what paces table writes. Two workers wrote about 7,800 rows/s without throttling on a table that had already seen that load. A new on-demand table starts at 4,000 writes/s, so expect some backoff there.

After 5 receives a message moves to the dead-letter queue, which keeps it for 14 days. No alarm watches that queue. Check the `SubjectAccessDeadLetterQueueUrl` stack output, then redrive the messages once the cause is fixed.

### Repeat requests

Once every message of a run is queued, the handler writes one marker to `SubjectAccessRunTable`, keyed `(AlgorithmId, RunId)`, with a hash of the payload. After that the same payload returns `202` without being queued again, and a different one returns `409`.

A run without a marker was not fully queued, so sending it again queues all of it. Rows are keyed by the payload, so messages from the earlier attempt write to the same rows. The marker does not prove the rows were written.

Uncompressed batches from older EIFs never write a marker, because more batches of the same run can follow.

### Limits

| Limit | Value |
| --- | --- |
| Compressed body | 4.5 MB, about 210K UUIDs. Base64 brings it to Lambda's 6 MB request limit. The client refuses a larger body and reports `subject-access-failed`. |
| Decompressed body | 16 MiB, `413` above it |
| Uncompressed body | 1,000 ids, `413` above it |

Uncompressed JSON is still accepted for EIFs built before the single-request client, which send batches of 1,000 until their algorithm is re-registered.

## Authentication

`POST /subject-access` verifies the ML-DSA-87 access token that verifier-service mints only after a successful Nitro attestation (`src/lib/jwt.ts` on the shared `@srads/common/jwt` verifier, with SPKI-pinned TLS on the JWKS fetch and `aud=log-service`; `VERIFIER_JWKS_URL` and `VERIFIER_JWKS_PUBKEY_SHA256` are required at startup). The token's `sub` must match the request's `algorithmId`, and the request's `runId` must match the token's `run_id`, so the trail cannot be written for another algorithm or run. The read paths are open, matching the PDM DSAR relay.

## Key model

Partition key `DataSubjectId`, sort key `Sk = <timestamp>#<algorithmId>#<runId>`. That tuple is unique per item: a data subject's record lives on exactly one PDM page, so it is read once per run by exactly one algorithm. Every part comes from the payload, so an SQS redelivery overwrites an identical row.

## Prerequisites (manual, one-time, outside this repo's IaC)

- A hostname with an issued ACM certificate: `log.sr.secure-rads.org`. Pass the certificate ARN as a param; the stack does not create it.

## Deploy

```sh
bun install
bunx serverless deploy \
  --param="domainName=log.sr.secure-rads.org" --param="certificateArn=$LOG_CERT_ARN"
```

Point the hostname at the stack output `PublicApiRegionalDomainName` with a DNS-only record.
