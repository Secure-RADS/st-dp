import { setTimeout as sleep } from "node:timers/promises";

const MAX_THROTTLE_ATTEMPTS = 8;
const BACKOFF_BASE_MS = 50;
const BACKOFF_JITTER_MS = 100;

function hasErrorName(error: unknown, name: string): boolean {
  return error instanceof Error && error.name === name;
}

export async function withThrottleRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!hasErrorName(error, "ThrottlingException") || attempt >= MAX_THROTTLE_ATTEMPTS) throw error;
      await sleep(BACKOFF_BASE_MS * 2 ** attempt + Math.random() * BACKOFF_JITTER_MS);
    }
  }
}

// Resolves undefined when the target table does not exist, so callers can answer 404 instead of 500.
export async function ifTableExists<T>(operation: Promise<T>): Promise<T | undefined> {
  try {
    return await operation;
  } catch (error) {
    if (hasErrorName(error, "ResourceNotFoundException")) return undefined;
    throw error;
  }
}
