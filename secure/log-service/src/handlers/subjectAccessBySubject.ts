import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requiredEnv } from "@srads/common/env";
import { jsonResponse } from "@srads/common/http";
import { queryAccesses } from "@srads/common/subject-access";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { z } from "zod";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("SUBJECT_ACCESS_TABLE");
const dataSubjectIdSchema = z.string().min(1);

// Data-subject view: a single subject's access trail, queried by their UUID (the PDM DSAR proxy relays here).
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const parsed = dataSubjectIdSchema.safeParse(event.pathParameters?.dataSubjectId);
  if (!parsed.success) return jsonResponse(400, { error: "missing dataSubjectId" });
  const dataSubjectId = parsed.data;

  const accesses = await queryAccesses(ddb, table, dataSubjectId);
  return jsonResponse(200, { dataSubjectId, accesses });
};
