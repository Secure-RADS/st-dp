import { createHash, X509Certificate } from "node:crypto";
import https from "node:https";
import type { PeerCertificate } from "node:tls";

export interface HttpsResponse {
  status: number;
  body: string;
}

// Returns a checkServerIdentity callback that pins the peer's leaf SPKI on top of normal CA verification.
export function pinnedServerIdentity(pinSha256: string, service: string) {
  const want = pinSha256.toLowerCase();
  return (_hostname: string, cert: PeerCertificate): Error | undefined => {
    const spki = new X509Certificate(cert.raw).publicKey.export({ type: "spki", format: "der" });
    const got = createHash("sha256").update(spki).digest("hex");
    return got === want ? undefined : new Error(`${service} public key does not match pinned hash`);
  };
}

// Status handling is left to the caller: some endpoints treat 404 as a valid "not found" answer.
export function pinnedHttpsGet(url: URL, pinSha256: string, service: string): Promise<HttpsResponse> {
  const checkServerIdentity = pinnedServerIdentity(pinSha256, service);
  return new Promise((resolve, reject) => {
    https
      .get(url, { rejectUnauthorized: true, checkServerIdentity }, async (res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of res) chunks.push(chunk as Buffer);
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
        } catch (err) {
          reject(err);
        }
      })
      .on("error", reject);
  });
}
