import { stringify } from "csv-stringify/sync";

// detail is an object; flatten it to compact JSON so csv-stringify emits one cell, not [object Object].
export function toCsv<T extends { detail: unknown }>(rows: T[], columns: readonly (keyof T & string)[]): string {
  return stringify(
    rows.map((row) => ({ ...row, detail: row.detail == null ? "" : JSON.stringify(row.detail) })),
    { header: true, columns: [...columns] },
  );
}
