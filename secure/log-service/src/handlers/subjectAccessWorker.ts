import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requiredEnv } from "@srads/common/env";
import type { SQSHandler } from "aws-lambda";
import { parseSubjectAccessMessage } from "../lib/subjectAccessPayload.js";
import { writeAccesses } from "../lib/subjectAccessWrites.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = requiredEnv("SUBJECT_ACCESS_TABLE");

export const handler: SQSHandler = async (event) => {
  const batchItemFailures: { itemIdentifier: string }[] = [];
  for (const record of event.Records) {
    try {
      await writeAccesses(ddb, table, parseSubjectAccessMessage(record.body));
    } catch (error) {
      console.error(`subject-access message ${record.messageId} failed`, error);
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures };
};
