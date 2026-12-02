import { pinnedHttpsGet } from "@srads/common/tls";
import { z } from "zod";

const runAttestationSchema = z.object({
  runId: z.string(),
  algorithmId: z.string(),
  publicKey: z.string(),
});
type RunAttestation = z.infer<typeof runAttestationSchema>;

// Pinned to the verifier leaf SPKI, the same way downstream services pin the JWKS endpoint.
export async function fetchRunAttestation(
  host: string,
  pinSha256: string,
  runId: string,
): Promise<RunAttestation | undefined> {
  const url = new URL(`https://${host}/runs/${encodeURIComponent(runId)}`);
  const res = await pinnedHttpsGet(url, pinSha256, "verifier attestation server");
  if (res.status === 404) return undefined;
  if (res.status !== 200) throw new Error(`run attestation fetch returned ${res.status}`);

  const parsed = runAttestationSchema.safeParse(JSON.parse(res.body));
  if (!parsed.success) throw new Error("unexpected run attestation response shape");
  return parsed.data;
}
