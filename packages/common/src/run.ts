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

// The hostname is spliced into host shell and vsock-proxy config, so only plain DNS names are accepted.
const DNS_HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

const webhookUrlSchema = z.string().transform((value, ctx) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "webhookUrl must be a URL" });
    return z.NEVER;
  }
  if (url.protocol !== "https:" || url.username || url.password || !DNS_HOSTNAME.test(url.hostname)) {
    ctx.addIssue({ code: "custom", message: "webhookUrl must be https with a plain DNS hostname" });
    return z.NEVER;
  }
  return url.toString();
});

const webhookRunRequestSchema = runRequestSchema.extend({ webhookUrl: webhookUrlSchema });
type WebhookRunRequest = z.infer<typeof webhookRunRequestSchema>;

export function parseWebhookRunRequest(body: string | undefined): WebhookRunRequest | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body ?? "");
  } catch {
    return undefined;
  }
  const result = webhookRunRequestSchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}

const WEBHOOK_PROBE_TIMEOUT_MS = 5000;

// Any HTTP response counts as reachable. Known SSRF surface accepted for now; see the execution-service READMEs.
export async function webhookReachable(url: string): Promise<boolean> {
  try {
    await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_PROBE_TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}
