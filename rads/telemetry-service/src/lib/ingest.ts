import { createTelemetryIngest } from "@srads/common/telemetry";
import type { z } from "zod";
import { RUN_EVENTS } from "./events.js";

const { ingestedEventSchema, parseIngestBody, parseIngestedEvent } = createTelemetryIngest(RUN_EVENTS);

export type IngestedEvent = z.infer<typeof ingestedEventSchema>;
export { parseIngestBody, parseIngestedEvent };
