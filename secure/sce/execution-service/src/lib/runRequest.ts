import { runRequestSchema } from "@srads/common/run";
import { z } from "zod";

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
