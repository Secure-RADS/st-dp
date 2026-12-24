# rads-execution-service

The execution-phase control plane for the RADS trusted baseline (the fully-trusted, no-enclave sibling of
`secure/sce/execution-service`): an API Gateway + TypeScript Lambda that, given an `AlgorithmId`, looks
up the algorithm's OCI image in S3 (via the `rads-algorithms` table), launches a plain Docker EC2 instance to
run it, and returns immediately. Results come back asynchronously by webhook to a per-run URL.

The request requires a `webhookUrl`:

```json
{ "algorithmId": "...", "size": 1000, "webhookUrl": "https://dc.example/results" }
```

The URL must be `https` with a plain DNS hostname (no IP literals or credentials), because it is written into the executor userdata. The control plane makes a 5s `HEAD` reachability check with redirects disabled; any HTTP response counts, only DNS/TLS/connection failures return `400 webhook unreachable`. That probe is the same accepted SSRF surface as secure-rads. The result is unsigned: rads is the fully-trusted baseline.

`POST /run` is fire-and-forget: it assigns a `runId`, looks up `{Bucket, Key}` for the `AlgorithmId` in the
`rads-algorithms` DynamoDB table (PK `AlgorithmId`), and — when `size` is set — rejects the request if that
count exceeds the rows already seeded for the algorithm in PDM. The check calls PDM's public `/count` endpoint; this Lambda has no DynamoDB access to PDM. It then launches a per-run EC2 executor, and returns
`202 {runId, algorithmId, instanceId, status: "pending"}`. The executor installs AWS CLI + Docker, downloads
`rads-host-tools` from `s3://<images-bucket>/executor/rads-host-tools`, `aws s3 cp`s the image tar into place,
`docker load`s it, fetches PDM records up to the requested size into `/opt/rads/run/records.json`, then `docker run`s the
image with that directory bind-mounted at `/data`, `RECORDS_PATH=/data/records.json` / `RESULT_PATH=/data/result.json`
set, and `--cpus 1 --memory 2048m` so the container matches the secure-rads enclave allocation. The app reads the records file and writes its result file; the executor ships that file as the output, falling
back to the container's stdout for diagnostics. On exit it POSTs
`{runId, instanceId, algorithmId, status, output, diag?}` to the webhook and terminates itself. curl retries
timeouts, connection refusals, `408`, `429`, and `5xx` up to three times; any other non-2xx is final.

If the webhook is rads result-consumer's `ResultWebhookUrl`, it persists the result to the `rads-run-results`
table (PK `RunId`), and `GET /run/{runId}?algorithmId={algorithmId}` returns `{runId, status: "pending"}` until
the result lands, then the stored result. For any other webhook, `GET /run/{runId}` stays `pending`.

Lifecycle events are posted to telemetry-service `POST /events` (the ingest contract
`{algorithmId, runId, event, timestamp, detail?}`): the control plane logs `run-requested` and
`executor-launched` / `launch-failed`, and the executor posts `executor-ready`, `artifact-retrieved`,
`records-fetched`, `records-stored-locally`, `compute-completed`, and `executor-finished` over HTTPS,
plus `subject-access-failed` and `run-failed` when the access trail cannot be queued.
The fetch helper emits `records-fetched` before serializing/writing the records file; userdata emits
`records-stored-locally` only after that write succeeds. `executor-finished` is timestamped after result publication.

PDM returns a standalone `dataSubjectIds` list aligned with the records. The fetch helper prints those ids
on stdout, userdata holds them in a shell variable, and `records.json` stays `{recordId, data}`. After a
successful `docker run` with a nonempty result and subject list, the executor posts the whole list to
log-service `POST /subject-access` as one unauthenticated gzip request. Release requires HTTP `202`
queue acceptance. The compressed body is capped at 4,500,000 bytes. Transport errors, `429`, and
`5xx` are retried for up to 3 total attempts within 60 seconds, with a 30-second limit per attempt.
If logging fails, the webhook receives `exit:1`, empty `output`, and an error in `diag.error`.
A missing or empty result file still falls back to stdout.

## Deployment

The Lambda stack references shared rads infrastructure by name/parameter. Deploy with all params:

```sh
bun install
bunx serverless deploy \
  --param="imagesBucket=rads-images" \
  --param="algorithmTable=rads-algorithms" \
  --param="runResultsTable=rads-run-results" \
  --param="pdmUrl=https://pdm.example.org" \
  --param="vpcId=<VPC id>"
```

The executor AMI defaults to the AL2023 arm64 build pinned in `serverless.yml`, shared with secure-rads; override with `--param="amiId=..."` only to move both trees together.

`scripts/deploy.sh` ships the executor host helpers (linux/arm64 static binary) to the images bucket on every deploy of this unit, so the binary always matches the userdata. To ship them alone:

```sh
make -C rads/sce/execution-service ship
```

That uploads `dist/rads-host-tools` to `s3://rads-images/executor/rads-host-tools`. Userdata downloads it during host provisioning.
`instanceType` defaults to `c6g.large` (arm64, matching the arm64 algorithm images); set it to match the image
architecture you run. `region` defaults to `ap-southeast-2`. The security group, instance role, and instance
profile are created by this stack; the tables/bucket/AMI/VPC already exist.

## Env vars the executor userdata needs (operator-set)

The EC2 userdata is rendered by the Lambda at launch from the values below, so an operator sets them once as
Lambda environment (via the Serverless params above). Values drawn from the launch request / DB record at run
time are noted as such.

- `PDM_URL` - the PDM endpoint the executor downloads records from before the app runs (not passed to the container).
- `LOG_HOST` - log-service hostname for `POST /subject-access` (default `log.r.secure-rads.org`); rendered into userdata as `LogHost`.
- `REGION` - from the instance/AWS_REGION; not operator-set.
- `AlgorithmId`, `RunId`, `S3Bucket`, `S3Key`, `WebhookUrl` - from the launch request and `rads-algorithms` record.

The executor's data path is fixed: it writes `/opt/rads/run/records.json` and mounts `/opt/rads/run` at
`/data`, so the app contract is `RECORDS_PATH` (read) and `RESULT_PATH` (write).

Control-plane env used to launch the executor (from the same params): `EXECUTOR_AMI_ID`, `EXECUTOR_INSTANCE_TYPE`, `EXECUTOR_AZ`,
`EXECUTOR_SECURITY_GROUP_ID` (from stack), `EXECUTOR_INSTANCE_PROFILE_ARN` (from stack), plus `ALGORITHM_TABLE`
and `RUN_RESULTS_TABLE`.

## Executor permissions (per run)

The executor instance role can read `rads-images` (for the tar and host-tools) and terminate itself
(tag-scoped to `ManagedBy=rads-execution-service`). Result delivery and timeline events go out over HTTPS;
the role has no SQS permission.
