import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { CostPhase, costEvent, recordRequest } from "@srads/common/cost";
import { requiredEnv } from "@srads/common/env";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { z } from "zod";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const tableName = requiredEnv("ALGORITHM_PCR_TABLE");

const registerAlgorithmBodySchema = z.object({
  algorithmId: z.string(),
  pcr0: z.string(),
  pcr1: z.string(),
  pcr2: z.string(),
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

  const parsed = registerAlgorithmBodySchema.safeParse(raw);
  if (!parsed.success) {
    return { statusCode: 400, body: "expected algorithmId, pcr0, pcr1, pcr2 as strings" };
  }
  const body = parsed.data;

  const write = await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        AlgorithmId: body.algorithmId,
        PCR0: body.pcr0,
        PCR1: body.pcr1,
        PCR2: body.pcr2,
        createdAt: new Date().toISOString(),
      },
      ReturnConsumedCapacity: "TOTAL",
    }),
  );

  await costEvent(
    body.algorithmId,
    body.algorithmId,
    CostPhase.Build,
    "dynamodb",
    "write-capacity",
    write.ConsumedCapacity?.CapacityUnits ?? 0,
  );
  await recordRequest(body.algorithmId, body.algorithmId, CostPhase.Build, startedAt);
  return { statusCode: 201, body: JSON.stringify({ algorithmId: body.algorithmId }) };
};
