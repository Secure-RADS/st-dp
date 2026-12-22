// Producers (registry, execution control plane, EC2 executor, result-consumer) mirror this list; keep in sync.
export const RUN_EVENTS = [
  "image-uploaded",
  "algorithm-registered",
  "run-requested",
  "executor-launched",
  "launch-failed",
  "executor-ready",
  "artifact-retrieved",
  "records-fetched",
  "records-stored-locally",
  "subject-access-failed",
  "compute-completed",
  "executor-finished",
  "result-persisted",
] as const;
