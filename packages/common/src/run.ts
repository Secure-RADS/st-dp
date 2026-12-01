import { z } from "zod";

export const runRequestSchema = z.object({
  algorithmId: z.string().min(1),
  size: z.number().int().positive().optional(),
});
export type RunRequest = z.infer<typeof runRequestSchema>;

export function parseRunRequest(body: string | undefined): RunRequest | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body ?? "");
  } catch {
    return undefined;
  }
  const result = runRequestSchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}

export const pdmCountResponseSchema = z.object({
  count: z.number(),
});
export type PdmCountResponse = z.infer<typeof pdmCountResponseSchema>;

export function parsePdmCountResponse(raw: unknown): number | undefined {
  const result = pdmCountResponseSchema.safeParse(raw);
  return result.success ? result.data.count : undefined;
}

export function parsePdmCountJson(raw: string): number | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return parsePdmCountResponse(parsed);
}
