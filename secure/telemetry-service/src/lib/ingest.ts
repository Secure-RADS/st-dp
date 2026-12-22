import { createTelemetryIngest } from "@srads/common/telemetry";
import type { z } from "zod";
import { HOST_EVENTS, INTERNAL_EVENTS, RUN_EVENTS } from "./events.js";

const { ingestedEventSchema, parseIngestBody, parseIngestedEvent } = createTelemetryIngest(RUN_EVENTS, {
  hostEvents: HOST_EVENTS,
  serviceEvents: INTERNAL_EVENTS,
});

export type IngestedEvent = z.infer<typeof ingestedEventSchema>;
export { parseIngestBody, parseIngestedEvent };
