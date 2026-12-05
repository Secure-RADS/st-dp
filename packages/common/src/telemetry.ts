import { z } from "zod";

export const TELEMETRY_ORIGINS = ["enclave", "host", "service"] as const;
export const telemetryOriginSchema = z.enum(TELEMETRY_ORIGINS);
export type TelemetryOrigin = z.infer<typeof telemetryOriginSchema>;

export interface TelemetryIngestOptions {
  hostEvents: readonly string[];
  serviceEvents?: readonly string[];
}

function nonEmptyString(key: string) {
  const message = `${key} must be a non-empty string`;
  return z.string({ error: message }).min(1, message);
}

const optionalRunIdSchema = z
  .string({ error: "runId must be a non-empty string when present" })
  .min(1, "runId must be a non-empty string when present")
  .nullish()
  .transform((value) => value ?? null);

const detailSchema = z.record(z.string(), z.unknown(), { error: "detail must be an object" });

function buildBaseShapes<const TEvents extends readonly [string, ...string[]]>(events: TEvents) {
  const eventSchema = z.enum(events, { error: `unknown event; allowed: ${events.join(", ")}` });

  const ingestBodyShape = {
    algorithmId: nonEmptyString("algorithmId"),
    event: nonEmptyString("event").pipe(eventSchema),
    timestamp: nonEmptyString("timestamp"),
    runId: optionalRunIdSchema,
    detail: detailSchema.optional(),
  };

  const ingestedEventShape = {
    algorithmId: nonEmptyString("algorithmId"),
    runId: nonEmptyString("runId").nullable(),
    event: eventSchema,
    timestamp: nonEmptyString("timestamp"),
    detail: detailSchema.nullable(),
    receivedAt: nonEmptyString("receivedAt"),
  };

  return { eventSchema, ingestBodyShape, ingestedEventShape };
}

function buildBaseIngest<const TEvents extends readonly [string, ...string[]]>(events: TEvents) {
  const { eventSchema, ingestBodyShape, ingestedEventShape } = buildBaseShapes(events);

  const ingestBodySchema = z.object(ingestBodyShape, { error: "body must be a JSON object" });
  const ingestedEventSchema = z.object(ingestedEventShape, { error: "body must be a JSON object" });
  type IngestedEvent = z.infer<typeof ingestedEventSchema>;

  function parseIngestBody(body: unknown): IngestedEvent | { error: string } {
    const result = ingestBodySchema.safeParse(body);
    if (!result.success) {
      return { error: result.error.issues[0]?.message ?? "invalid telemetry event" };
    }
    return {
      ...result.data,
      detail: result.data.detail ?? null,
      receivedAt: new Date().toISOString(),
    };
  }

  function parseIngestedEvent(raw: string): IngestedEvent {
    return ingestedEventSchema.parse(JSON.parse(raw));
  }

  return { eventSchema, ingestBodySchema, ingestedEventSchema, parseIngestBody, parseIngestedEvent };
}

function buildOriginIngest<const TEvents extends readonly [string, ...string[]]>(
  events: TEvents,
  hostEvents: readonly string[],
  serviceEvents: readonly string[] = [],
) {
  const { eventSchema, ingestBodyShape, ingestedEventShape } = buildBaseShapes(events);
  const hostEventSet = new Set<string>(hostEvents);
  const serviceEventSet = new Set<string>(serviceEvents);

  const ingestBodySchema = z
    .object({ ...ingestBodyShape, origin: z.unknown().optional() }, { error: "body must be a JSON object" })
    .transform((data, ctx) => {
      if (!hostEventSet.has(data.event) && data.origin !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["origin"],
          message: "origin is only accepted for host events",
        });
        return z.NEVER;
      }
      const origin: TelemetryOrigin = hostEventSet.has(data.event)
        ? "host"
        : serviceEventSet.has(data.event)
          ? "service"
          : "enclave";
      return {
        algorithmId: data.algorithmId,
        runId: data.runId,
        event: data.event,
        timestamp: data.timestamp,
        detail: data.detail,
        origin,
      };
    });

  // Default to "service" so in-flight SQS messages without origin still parse during rollout.
  const ingestedEventSchema = z.object(
    { ...ingestedEventShape, origin: telemetryOriginSchema.default("service") },
    { error: "body must be a JSON object" },
  );
  type IngestedEvent = z.infer<typeof ingestedEventSchema>;

  function parseIngestBody(body: unknown): IngestedEvent | { error: string } {
    const result = ingestBodySchema.safeParse(body);
    if (!result.success) {
      return { error: result.error.issues[0]?.message ?? "invalid telemetry event" };
    }
    return {
      ...result.data,
      detail: result.data.detail ?? null,
      receivedAt: new Date().toISOString(),
    };
  }

  function parseIngestedEvent(raw: string): IngestedEvent {
    return ingestedEventSchema.parse(JSON.parse(raw));
  }

  return { eventSchema, ingestBodySchema, ingestedEventSchema, parseIngestBody, parseIngestedEvent };
}

export function createTelemetryIngest<const TEvents extends readonly [string, ...string[]]>(
  events: TEvents,
): ReturnType<typeof buildBaseIngest<TEvents>>;
export function createTelemetryIngest<const TEvents extends readonly [string, ...string[]]>(
  events: TEvents,
  options: TelemetryIngestOptions,
): ReturnType<typeof buildOriginIngest<TEvents>>;
export function createTelemetryIngest<const TEvents extends readonly [string, ...string[]]>(
  events: TEvents,
  options?: TelemetryIngestOptions,
) {
  return options ? buildOriginIngest(events, options.hostEvents, options.serviceEvents) : buildBaseIngest(events);
}
