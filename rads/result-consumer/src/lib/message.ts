import { z } from "zod";

export const runResultMessageSchema = z.object({
  runId: z.string().min(1),
  instanceId: z.string().optional(),
  algorithmId: z.string().min(1),
  status: z.string().optional(),
  output: z.string().optional(),
  diag: z.unknown().optional(),
});
export type RunResultMessage = z.infer<typeof runResultMessageSchema>;

export function parseRunResultMessage(raw: string): RunResultMessage | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const result = runResultMessageSchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}
