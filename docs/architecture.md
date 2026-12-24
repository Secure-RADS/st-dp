# Architecture

ST-DP separates the Data Controller (DC) that decides why personal data is processed from the
services that hold, process, and record that processing. This repository implements the Secure
Computing Environment (SCE) and its supporting evaluation services on AWS Nitro Enclaves (`secure/`,
Secure-RADS), alongside the trusted Docker Computing Environment (CE) baseline (`rads/`, RADS) for
performance and overhead comparison.

![ST-DP architecture](images/st-dp-architecture.png)

## Components

- **Data Subject (DS)** gives consent and personal data, and queries how the data was used to
  exercise GDPR ex-post transparency and right of access (Art. 5(1), Art. 15).
- **Personal Data Management (PDM)** stores personal data against its consent and algorithm, serves
  it only to an attested SCE, and answers DS queries by querying the Log Service (in the PoC,
  `GET /subject/{dataSubjectId}` relays to `log-service`).
- **Algorithm Registry (AR)** holds algorithms that were vetted and validated against a consent, and
  registers their reference measurements with the Verifier. In this PoC, `registry-service` performs
  the build and registration; algorithm vetting and consent approval are out of scope.
- **Verifier** stores the expected measurements per algorithm and issues a signed, time-constrained
  token to an SCE that attests correctly.
- **Key Management Service (KMS)** releases the data-encryption key only to an SCE holding a valid
  verifier token and matching attestation measurements.
- **Log Service** holds the data-subject access trail that supports DS and Supervisory Authority
  queries.
- **Telemetry Service** holds the best-effort build and run timeline used for performance, debugging,
  and benchmark exports.
- **Secure Computing Environment (SCE)** fetches encrypted records, decrypts them inside the enclave,
  runs the Data Controller's algorithm, and records the processing activity with the Log Service.

### Scope and trust boundaries

The PoC focuses on implementing and evaluating the SCE; AR, Verifier, KMS, PDM, and Log Service are
implemented as supporting services for that evaluation. Consent capture, algorithm vetting, and
consent-to-algorithm validation are out of scope, and the Supervisory Authority role is served by the
transparency portal's read-only authority view rather than a separate service.

In the ST-DP threat model, the Data Controller and parent host are untrusted, while the TEE hardware
and supporting third-party services (AR, Verifier, KMS, Log Service, and PDM availability) are
trusted. TEE side-channel attacks and metadata leakage through the parent host are out of scope. See
[`limitations.md`](limitations.md) for PoC implementation shortcuts.

## Secure-RADS (SCE): the two phases

### Build phase (CSAV)

A Data Controller uploads a Docker image tarball and assigns it an `algorithmId`. `registry-service`
converts the archive to an OCI image (`skopeo`) and unpacks it without a Docker daemon (`umoci`),
layers the SCE Unit and `nsjail` on top, and builds a single Nitro Enclave Image File (EIF). It
registers the EIF's PCR measurements against that `algorithmId` with the Verifier Service over mTLS,
provisions or updates the per-algorithm KMS key policy, and stores the EIF in S3, recording
`algorithmId -> S3 path` in DynamoDB.

### Execution phase (SCE)

A caller POSTs an `algorithmId` and `webhookUrl` to the API Gateway and Lambda `execution-service`
control plane, which launches a per-run Nitro Enclave parent EC2 instance. Inside the enclave, the
SCE Unit seeds enclave entropy from the Nitro Security Module (NSM) and attests to the Verifier
Service.

Once attestation passes, the SCE Unit fetches that algorithm's encrypted records from the PDM
Service, gets the data key unwrapped through the KMS Service using its attestation document, decrypts
the records in enclave memory, and writes `records.json` for the jailed Data Controller app
(`RECORDS_PATH` and `RESULT_PATH`, matching the RADS file contract). After the app succeeds, the SCE
Unit posts the subject-access records to the Log Service; if logging fails, the run fails, the app
output is withheld, and a signed `exit:1` error result is sent instead.

Results come back asynchronously: `POST /run` returns a `runId` immediately, and the enclave signs
the result with its attested key and POSTs it to the per-run webhook. When that webhook is
`result-consumer`, it verifies the signature against the Verifier and stores the result for
`GET /run/{runId}?algorithmId={algorithmId}`.

## RADS (CE baseline)

[`rads/`](../rads/) is the fully-trusted baseline sibling: no KMS, no Nitro Enclave, and no Verifier.
Per-run containers are capped to the same compute allocation as the enclave (`1 vCPU`, `2048 MiB` on
`c6g.large`).

- **Build phase:** a caller requests a presigned S3 PUT URL from `registry-service`
  ([`rads/csav/registry-service`](../rads/csav/registry-service/), `POST /upload`), uploads the Data
  Controller's Docker image tarball directly to S3, and calls `POST /register` to verify the object
  and record `algorithmId -> S3 path` in DynamoDB.
- **Execution phase:** `execution-service`
  ([`rads/sce/execution-service`](../rads/sce/execution-service/README.md)) launches a plain EC2
  executor that loads the image with Docker, fetches plaintext records from PDM into `records.json`,
  and runs the app with `RECORDS_PATH` and `RESULT_PATH`.
- **Result delivery and logging:** the executor records subject access with `rads/log-service` and
  POSTs the result file asynchronously, unsigned, to the per-run webhook (`result-consumer` stores it
  for `GET /run/{runId}?algorithmId={algorithmId}`); stdout is the diagnostic fallback.
  `rads/telemetry-service` records the run timeline.

Every RADS AWS resource is prefixed `rads-`; every Secure-RADS resource is prefixed `secure-rads-`,
so both systems deploy and run side by side in one account and region.

## Observability and cost metering

Throughout both phases, every component posts timestamped events to `telemetry-service`, so a run's
full timeline from build to execution can be exported for benchmarking. `log-service` records only
the data-subject access trail.

Components also report selected, attributable AWS operations to `cost-service`, keyed by
`(AlgorithmId, runId)`, so estimated costs can be summed per AWS service. See
[`cost-service.md`](cost-service.md) for emission points, pricing rules, and exclusions.

For event-by-event plaintext flows covering both phases:

- [`e2e-secure-rads.txt`](e2e-secure-rads.txt)
- [`e2e-rads.txt`](e2e-rads.txt)
