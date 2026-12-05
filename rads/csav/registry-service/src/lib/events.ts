// Keep these build events in sync with telemetry-service/src/lib/events.ts, which validates them at ingest.
export const RegistryEvent = {
  ImageUploaded: "image-uploaded",
  AlgorithmRegistered: "algorithm-registered",
} as const;
