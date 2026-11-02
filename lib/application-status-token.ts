import { createHash, timingSafeEqual } from "crypto";

// Signed pointer to a Tenant.id, used by the application-status page's link (SRS 1.5). Not
// persisted as its own row — the token is a signed pointer verified by recomputing the HMAC
// rather than a database lookup, since there's no natural "status token" table to store it in
// and SRS 1.5 doesn't ask for one; this keeps the status-link mechanism self-contained without
// inventing a new persisted entity for a single read-only use case.
function hmac(tenantId: string): string {
  const secret = process.env.AUTH_SECRET ?? "dev-only-insecure-secret";
  return createHash("sha256").update(`${tenantId}:${secret}`).digest("hex");
}

export function signStatusToken(tenantId: string): string {
  return `${Buffer.from(tenantId).toString("base64url")}.${hmac(tenantId)}`;
}

// Constant-time HMAC comparison — not strictly required for a fixed-length hex digest compared
// with `===`, but used anyway to not rely on that nuance.
export function verifyStatusToken(token: string): string | null {
  const [encoded, mac] = token.split(".");
  if (!encoded || !mac) return null;

  let tenantId: string;
  try {
    tenantId = Buffer.from(encoded, "base64url").toString("utf-8");
  } catch {
    return null;
  }

  const expectedBuf = Buffer.from(hmac(tenantId), "hex");
  const actualBuf = Buffer.from(mac, "hex");
  if (expectedBuf.length !== actualBuf.length) return null;

  return timingSafeEqual(expectedBuf, actualBuf) ? tenantId : null;
}
