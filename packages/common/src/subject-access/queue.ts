import { SendMessageBatchCommand, type SQSClient } from "@aws-sdk/client-sqs";
import { retryAsync } from "ts-retry";

const MAX_TRY = 5;
const BASE_DELAY_MS = 50;

// SendMessageBatch reports per-message failures in a 200 response, so only those entries are re-sent.
export async function sendBatch(sqs: SQSClient, queueUrl: string, bodies: string[]): Promise<void> {
  let pending = bodies.map((body, index) => ({ Id: String(index), MessageBody: body }));
  await retryAsync(
    async () => {
      const { Failed = [] } = await sqs.send(new SendMessageBatchCommand({ QueueUrl: queueUrl, Entries: pending }));
      const failedIds = new Set(Failed.map((entry) => entry.Id));
      pending = pending.filter((entry) => failedIds.has(entry.Id));
      if (pending.length > 0) {
        throw new Error(`${pending.length} subject-access messages not queued: ${Failed[0].Code}`);
      }
    },
    { maxTry: MAX_TRY, delay: ({ currentTry }) => Math.random() * BASE_DELAY_MS * 2 ** currentTry },
  );
}
