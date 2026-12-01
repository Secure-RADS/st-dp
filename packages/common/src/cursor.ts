import { z } from "zod";

export const cursorKeySchema = z.record(z.string(), z.unknown());
export type CursorKey = z.infer<typeof cursorKeySchema>;

export function decodeCursor(cursor: string): CursorKey | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const result = cursorKeySchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}

export function encodeCursor(key: CursorKey): string {
  return Buffer.from(JSON.stringify(key)).toString("base64url");
}
