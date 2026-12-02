import { createPublicKey, verify as verifySignature } from "node:crypto";
import { z } from "zod";

const SIGNATURE_CONTEXT = "sce-result-v1\n";

const signedResultPayloadSchema = z.object({
  runId: z.string(),
  algorithmId: z.string(),
  status: z.string(),
  output: z.string(),
});
type SignedResultPayload = z.infer<typeof signedResultPayloadSchema>;

function parseSignedResultPayload(raw: string): SignedResultPayload | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const result = signedResultPayloadSchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}

export interface SignedResultMessage {
  runId?: unknown;
  algorithmId?: unknown;
  payload?: unknown;
  signature?: unknown;
}

// The enclave signs the exact payload bytes it sent, so verification never depends on JSON re-serialization.
export function verifySignedResult(
  message: SignedResultMessage,
  attestedAlgorithmId: string,
  publicKeyBase64: string,
): SignedResultPayload | undefined {
  if (
    typeof message.runId !== "string" ||
    typeof message.payload !== "string" ||
    typeof message.signature !== "string"
  ) {
    return undefined;
  }

  const payload = parseSignedResultPayload(Buffer.from(message.payload, "base64").toString("utf8"));
  if (!payload) return undefined;
  if (payload.runId !== message.runId || payload.algorithmId !== attestedAlgorithmId) return undefined;

  try {
    const payloadBytes = Buffer.from(message.payload, "base64");
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64, "base64"), format: "der", type: "spki" });
    const signature = Buffer.from(message.signature, "base64");
    const signedBytes = Buffer.concat([Buffer.from(SIGNATURE_CONTEXT), payloadBytes]);
    if (!verifySignature("sha256", signedBytes, { key, dsaEncoding: "der" }, signature)) return undefined;
  } catch {
    return undefined;
  }

  return payload;
}
