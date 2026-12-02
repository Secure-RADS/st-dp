import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { CostPhase, costEvent, recordRequest } from "@srads/common/cost";
import { requiredEnv } from "@srads/common/env";
import { emitEvent } from "@srads/common/log";
import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { parseRunResultMessage } from "../lib/message.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("RUN_RESULTS_TABLE");

function jsonResponse(statusCode: number, body: unknown) {
  return { statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

// A DynamoDB failure returns 500 so the executor's webhook retry tries again.
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const startedAt = process.hrtime.bigint();
  const message = parseRunResultMessage(event.body ?? "");
  if (!message) return jsonResponse(400, { error: "invalid result" });

  const write = await ddb.send(
    new PutCommand({
      TableName: table,
      Item: {
        RunId: message.runId,
        InstanceId: message.instanceId,
        AlgorithmId: message.algorithmId,
        Status: message.status,
        Output: message.output ?? "",
        Diag: message.diag ?? null,
        ReceivedAt: new Date().toISOString(),
      },
      ReturnConsumedCapacity: "TOTAL",
    }),
  );

  await costEvent(
    message.algorithmId,
    message.runId,
    CostPhase.Execution,
    "dynamodb",
    "write-capacity",
    write.ConsumedCapacity?.CapacityUnits ?? 0,
  );
  await recordRequest(message.algorithmId, message.runId, CostPhase.Execution, startedAt);
  await emitEvent(message.algorithmId, message.runId, "result-persisted", { status: message.status });
  return jsonResponse(200, { runId: message.runId });
};
