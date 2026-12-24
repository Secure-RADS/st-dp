export interface SubjectAccessRow {
  dataSubjectId: string;
  algorithmId: string;
  runId: string;
  timestamp: string;
  receivedAt: string;
}

// The sort key is (timestamp, algorithmId, runId), unique per item: a data subject's record lives on exactly one
// PDM page, so it is read once per run by exactly one algorithm. Every part comes from the payload, so an SQS
// redelivery or a resend overwrites an identical row.
export function toItem(row: SubjectAccessRow): Record<string, unknown> {
  return {
    DataSubjectId: row.dataSubjectId,
    Sk: `${row.timestamp}#${row.algorithmId}#${row.runId}`,
    AlgorithmId: row.algorithmId,
    RunId: row.runId,
    Timestamp: row.timestamp,
    ReceivedAt: row.receivedAt,
  };
}

export function toRow(item: Record<string, unknown>): SubjectAccessRow {
  return {
    dataSubjectId: item.DataSubjectId as string,
    algorithmId: item.AlgorithmId as string,
    runId: item.RunId as string,
    timestamp: item.Timestamp as string,
    receivedAt: item.ReceivedAt as string,
  };
}
