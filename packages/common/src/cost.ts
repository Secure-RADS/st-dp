import { randomUUID } from "node:crypto";
import { z } from "zod";

export const CostPhase = {
  Build: "build",
  Execution: "execution",
} as const;

export const costPhaseSchema = z.enum([CostPhase.Build, CostPhase.Execution], {
  error: (issue) => `unknown phase: ${String(issue.input)}; allowed: ${Object.values(CostPhase).join(", ")}`,
});
export type CostPhase = z.infer<typeof costPhaseSchema>;

export const AWS_SERVICES = ["s3", "dynamodb", "sqs", "ec2", "lambda", "apigateway"] as const;

export const awsServiceSchema = z.enum(AWS_SERVICES, {
  error: (issue) => `unknown service: ${String(issue.input)}; allowed: ${AWS_SERVICES.join(", ")}`,
});
export type AwsService = z.infer<typeof awsServiceSchema>;

const COST_UNITS = ["request", "byte", "read-request-unit", "write-request-unit", "second", "gb-second"] as const;
const costUnitSchema = z.enum(COST_UNITS);
export type CostUnit = z.infer<typeof costUnitSchema>;

export const COST_OPERATIONS = {
  s3: ["put", "get", "head", "list"],
  dynamodb: ["read-capacity", "write-capacity", "read", "write"],
  sqs: ["send", "receive", "delete"],
  ec2: ["instance"],
  lambda: ["invocation", "compute"],
  apigateway: ["request"],
} as const;

const OPERATION_SCHEMAS = {
  s3: z.enum(COST_OPERATIONS.s3),
  dynamodb: z.enum(COST_OPERATIONS.dynamodb),
  sqs: z.enum(COST_OPERATIONS.sqs),
  ec2: z.enum(COST_OPERATIONS.ec2),
  lambda: z.enum(COST_OPERATIONS.lambda),
  apigateway: z.enum(COST_OPERATIONS.apigateway),
} as const;

export const costOperationSchema = z.union([
  OPERATION_SCHEMAS.s3,
  OPERATION_SCHEMAS.dynamodb,
  OPERATION_SCHEMAS.sqs,
  OPERATION_SCHEMAS.ec2,
  OPERATION_SCHEMAS.lambda,
  OPERATION_SCHEMAS.apigateway,
]);
export type CostOperation = z.infer<typeof costOperationSchema>;

function nonEmptyString(key: string) {
  const message = `${key} must be a non-empty string`;
  return z.string({ error: message }).min(1, message);
}

const detailSchema = z.record(z.string(), z.unknown(), { error: "detail must be an object" });

const costEventCommonFields = {
  algorithmId: nonEmptyString("algorithmId"),
  runId: nonEmptyString("runId"),
  eventId: nonEmptyString("eventId"),
  timestamp: nonEmptyString("timestamp"),
  phase: costPhaseSchema,
  service: awsServiceSchema,
  operation: z.unknown(),
  quantity: z
    .number({ error: "quantity must be a non-negative number" })
    .min(0, "quantity must be a non-negative number"),
};

function validateServiceOperation<T extends { service: AwsService; operation: unknown }>(
  data: T,
  ctx: z.RefinementCtx,
): Omit<T, "operation"> & { operation: CostOperation } {
  const parsed = OPERATION_SCHEMAS[data.service].safeParse(data.operation);
  if (!parsed.success) {
    ctx.addIssue({
      code: "custom",
      path: ["operation"],
      message: `unknown operation for ${data.service}: ${String(data.operation)}; allowed: ${COST_OPERATIONS[data.service].join(", ")}`,
    });
    return z.NEVER;
  }
  return { ...data, operation: parsed.data };
}

export const costEventBodySchema = z
  .object(
    {
      ...costEventCommonFields,
      detail: detailSchema.optional(),
    },
    { error: "body must be a JSON object" },
  )
  .transform(validateServiceOperation);
export type CostEventBody = z.infer<typeof costEventBodySchema>;

export const ingestedCostEventSchema = z
  .object(
    {
      ...costEventCommonFields,
      detail: detailSchema.nullable(),
      receivedAt: nonEmptyString("receivedAt"),
    },
    { error: "body must be a JSON object" },
  )
  .transform(validateServiceOperation);
export type IngestedCostEvent = z.infer<typeof ingestedCostEventSchema>;

export function parseCostBody(body: unknown): IngestedCostEvent | { error: string } {
  const result = costEventBodySchema.safeParse(body);
  if (!result.success) {
    return { error: result.error.issues[0]?.message ?? "invalid cost event" };
  }
  return {
    ...result.data,
    detail: result.data.detail ?? null,
    receivedAt: new Date().toISOString(),
  };
}

export function parseIngestedCostEvent(raw: string): IngestedCostEvent {
  return ingestedCostEventSchema.parse(JSON.parse(raw));
}

const costEventsUrl = process.env.COST_HOST ? `https://${process.env.COST_HOST}/cost` : undefined;

// Bound metering latency so a slow cost-service cannot consume the producer's Lambda timeout.
const COST_EVENT_TIMEOUT_MS = 1_000;

// Lambda compute cost scales with configured memory, which defaults to 1024 MB here.
const LAMBDA_MEMORY_MB = 1024;

// Await metering before Lambda freeze, but never fail the caller when cost reporting fails.
export async function costEvent(
  algorithmId: string,
  runId: string,
  phase: CostPhase,
  service: AwsService,
  operation: CostOperation,
  quantity: number,
  detail?: Record<string, unknown>,
): Promise<void> {
  if (!costEventsUrl || !algorithmId || !runId || quantity < 0) return;
  try {
    const response = await fetch(costEventsUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        algorithmId,
        runId,
        eventId: randomUUID(),
        phase,
        service,
        operation,
        quantity,
        timestamp: new Date().toISOString(),
        detail,
      }),
      signal: AbortSignal.timeout(COST_EVENT_TIMEOUT_MS),
    });
    if (!response.ok) console.error(`cost event ${service}:${operation} rejected with HTTP ${response.status}`);
  } catch (error) {
    console.error(`cost event ${service}:${operation} failed`, error);
  }
}

function elapsedGbSeconds(startedAtNs: bigint): number {
  const seconds = Number(process.hrtime.bigint() - startedAtNs) / 1e9;
  return seconds * (LAMBDA_MEMORY_MB / 1024);
}

function lambdaEvents(algorithmId: string, runId: string, phase: CostPhase, gbSeconds: number): Promise<void>[] {
  return [
    costEvent(algorithmId, runId, phase, "lambda", "invocation", 1),
    costEvent(algorithmId, runId, phase, "lambda", "compute", gbSeconds),
  ];
}

export async function recordRequest(
  algorithmId: string,
  runId: string,
  phase: CostPhase,
  startedAtNs: bigint,
): Promise<void> {
  await Promise.all([
    costEvent(algorithmId, runId, phase, "apigateway", "request", 1),
    ...lambdaEvents(algorithmId, runId, phase, elapsedGbSeconds(startedAtNs)),
  ]);
}

export async function recordLambda(
  algorithmId: string,
  runId: string,
  phase: CostPhase,
  startedAtNs: bigint,
): Promise<void> {
  await Promise.all(lambdaEvents(algorithmId, runId, phase, elapsedGbSeconds(startedAtNs)));
}
