import { verifyAccessToken } from "./jwt.js";

// Returns null when the caller may proceed, otherwise the error to report.
export async function requireEnclaveToken(
  authorization: string | undefined,
  algorithmId: string,
  runId?: string | null,
): Promise<string | null> {
  if (!authorization?.startsWith("Bearer ")) return "missing bearer token";

  const validation = await verifyAccessToken(authorization.slice("Bearer ".length));
  if (!validation) return "invalid token";
  // Bind the access trail to the enclave's own algorithm so one attested enclave cannot write for another.
  if (validation.algorithmId !== algorithmId) return "token algorithm mismatch";
  // The token now carries the run it was minted for, so bind writes to that run too.
  if (runId && validation.runId !== runId) return "token run mismatch";
  return null;
}
