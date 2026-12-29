# Known limitations

These limitations are accepted as PoC scope. Do not run this deployment outside an isolated research
account or with real personal data.

## Access control

- Registry `/upload` is open to anything allowed by the CSAV security group, with no authentication.
  Rebuilding an existing `algorithmId` moves its KMS key policy to the new PCRs.
- Execution-service `POST /run` and `GET /run/{runId}` are unauthenticated and have no concurrency
  cap.
- Log-service subject-access read endpoints and the transparency portal authority view are public.
- Telemetry and cost ingest endpoints are unauthenticated.

## Cryptography and trust boundaries

- The enclave reads its webhook URL from the untrusted parent host's `runInfo`. Results stay signed,
  so a swapped URL can redirect or withhold a result, not forge one.
- Algorithms are not vetted, and output is not checked. A registered algorithm can return the records it
  reads.
- Subject access is logged only after the algorithm succeeds. An algorithm that receives decrypted
  records and then fails leaves no entry.
- Only the record `Data` payload is envelope-encrypted. `RecordId` and `DataSubjectId` are readable by
  the PDM service.
- Record encryption uses AES-GCM without associated data (AAD).
- Each deploy re-derives TLS pins from the live endpoints (trust on first use).

## Deployment and runtime

- The deploy workflow can be dispatched from any branch, and its OIDC role is broad.
- Executor and enclave hosts have no maximum lifetime.

## Observability and baseline

- Telemetry exports are unpaginated and bounded by the 6 MB Lambda response limit.
- RADS Data Controller containers run on the default Docker network.
