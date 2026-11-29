import { requiredEnv } from "@srads/common/env";
import { buildVerifierJwksVerifier } from "@srads/common/jwt";

// Every post-attestation enclave request must carry an attested access token minted for log-service.
export const verifyAccessToken = buildVerifierJwksVerifier({
  audience: "log-service",
  pubkeySha256: requiredEnv("VERIFIER_JWKS_PUBKEY_SHA256"),
  url: new URL(requiredEnv("VERIFIER_JWKS_URL")),
});
