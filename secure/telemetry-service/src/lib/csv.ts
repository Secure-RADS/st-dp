export interface EventRow {
  algorithmId: string;
  runId: string;
  event: string;
  timestamp: string;
  receivedAt: string;
  origin: string;
  detail: unknown;
}

export const EVENT_COLUMNS = [
  "algorithmId",
  "runId",
  "event",
  "timestamp",
  "receivedAt",
  "origin",
  "detail",
] as const satisfies readonly (keyof EventRow)[];

export function toRow(item: Record<string, unknown>): EventRow {
  return {
    algorithmId: item.AlgorithmId as string,
    runId: item.RunId as string,
    event: item.Event as string,
    timestamp: item.Timestamp as string,
    receivedAt: item.ReceivedAt as string,
    detail: item.Detail ?? null,
    origin: (item.Origin as string | undefined) ?? "service",
  };
}
