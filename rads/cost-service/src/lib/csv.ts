export interface CostRow {
  algorithmId: string;
  runId: string;
  phase: string;
  service: string;
  operation: string;
  quantity: number;
  unit: string;
  costUsd: number;
  timestamp: string;
  receivedAt: string;
  detail: unknown;
}

export const COST_COLUMNS = [
  "algorithmId",
  "runId",
  "phase",
  "service",
  "operation",
  "quantity",
  "unit",
  "costUsd",
  "timestamp",
  "receivedAt",
  "detail",
] as const satisfies readonly (keyof CostRow)[];

export function toRow(item: Record<string, unknown>): CostRow {
  return {
    algorithmId: item.AlgorithmId as string,
    runId: item.RunId as string,
    phase: item.Phase as string,
    service: item.Service as string,
    operation: item.Operation as string,
    quantity: item.Quantity as number,
    unit: item.Unit as string,
    costUsd: item.CostUsd as number,
    timestamp: item.Timestamp as string,
    receivedAt: item.ReceivedAt as string,
    detail: item.Detail ?? null,
  };
}

// CSV can't carry a cursor in the body, so the next-page token rides on a response header for clients that page.
export function csvHeaders(nextCursor: string | null): Record<string, string> {
  return nextCursor ? { "content-type": "text/csv", "x-next-cursor": nextCursor } : { "content-type": "text/csv" };
}
