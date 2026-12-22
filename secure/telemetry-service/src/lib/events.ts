// Keep producer event enums in sync with this ingest allowlist.
const PRE_ATTESTATION_EVENTS = ["enclave-started", "unit-ready"] as const;

const ENCLAVE_EVENTS = [
  "attested",
  "records-fetched",
  "records-decrypted",
  "records-stored-locally",
  "dc-app-completed",
  "subject-access-failed",
  "output-sent",
  "run-failed",
] as const;

// Host-reported checkpoints carry origin=host rather than being presented as enclave claims.
export const HOST_EVENTS = [
  "executor-ready",
  "artifact-retrieved",
  "enclave-launched",
  "enclave-launch-failed",
  "executor-finished",
] as const;

export const INTERNAL_EVENTS = [
  "build-started",
  "build-completed",
  "image-uploaded",
  "pcrs-registered",
  "kms-key-provisioned",
  "algorithm-registered",
  "build-failed",
  "run-requested",
  "executor-launched",
  "launch-failed",
  "result-persisted",
] as const;

export const RUN_EVENTS = [...PRE_ATTESTATION_EVENTS, ...ENCLAVE_EVENTS, ...HOST_EVENTS, ...INTERNAL_EVENTS] as const;
