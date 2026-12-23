# rads-pdm-service

Serverless Framework v4, TypeScript. The Personal Data Management Service for the baseline: stores per-user personal-data records as plaintext JSON in one DynamoDB table per algorithm, named `<PDM_TABLE_PREFIX>-<algorithmId>`, and serves them to the executor. The stack does not own the tables; seeding creates them.

## Endpoints

- `GET /records` - `?algorithmId=` selects which records are returned. Paginated via `?cursor=` (base64url of DynamoDB's `LastEvaluatedKey`), 500 items per page. Returns 404 when the algorithm has no PDM table. Each record is `{recordId, data}`, without a data subject id.
- `GET /count` - public metadata endpoint used by execution-service's size check. Returns the seeded record count for `?algorithmId=` and stops early when `?size=` is supplied. Returns 404 when the algorithm has no PDM table. Never returns personal data.

The baseline PDM is fully trusted: there is no access token, verifier round-trip, or envelope encryption, and records are stored and returned as plaintext. Both routes are plain server-auth TLS.

Bun is used as the local dev/bundle tool only (`bun install`) - the Lambda itself runs on the standard `nodejs24.x` runtime, no custom Bun runtime layer.

## Prerequisites (manual, one-time, outside this repo's IaC)

- A domain name (`pdm.r.secure-rads.org`) + ACM certificate already provisioned - `serverless.yml` takes these as `domainName`/`certificateArn` params, it does not create them.

## Deploy

```sh
bun install
bunx serverless deploy --param="domainName=pdm.r.secure-rads.org" --param="certificateArn=..."
```
