import { CostPhase, recordRequest } from "@srads/common/cost";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { z } from "zod";
import { refreshAccessToken } from "../lib/tokens.js";

const refreshBodySchema = z.object({
  refreshToken: z.string(),
  runId: z.string(),
});

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const startedAt = process.hrtime.bigint();
  if (!event.body) {
    return { statusCode: 400, body: "missing request body" };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: "invalid JSON" };
  }

  const parsed = refreshBodySchema.safeParse(raw);
  if (!parsed.success) {
    return { statusCode: 400, body: "expected refreshToken and runId as strings" };
  }
  const body = parsed.data;

  const result = await refreshAccessToken(body.refreshToken, body.runId);
  if (!result) {
    return { statusCode: 401, body: "refresh token invalid, expired, or revoked" };
  }

  await recordRequest(result.algorithmId, body.runId, CostPhase.Execution, startedAt);
  return { statusCode: 200, body: JSON.stringify(result.tokens) };
};
