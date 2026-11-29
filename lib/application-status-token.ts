import { createHash, timingSafeEqual } from "crypto";

// Signed pointer to a Tenant.id, used by the application-status page's link (SRS 1.5). Not
// persisted as its own row — the token is a signed pointer verified by recomputing the HMAC
// rather than a database lookup, since there's no natural "status token" table to store it in
// and SRS 1.5 doesn't ask for one; this keeps the status-link mechanism self-contained without
// inventing a new persisted entity for a single read-only use case.
function hmac(tenantId: string): string {
  // A-002: AUTH_SECRET is documented as an alias of NEXTAUTH_SECRET (lib/deploy/env-spec.ts); reading only AUTH_SECRET made every status link and the whole
  // signup submit (it signs a token after the Tenant row is committed) throw a 500 on a deployment that sets only NEXTAUTH_SECRET.
  let secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET/NEXTAUTH_SECRET is not set; refusing to sign/verify application status tokens in production.");
    }
    secret = "dev-only-insecure-secret";
  }
  return createHash("sha256").update(`${tenantId}:${secret}`).digest("hex");
}

// F-105: new links carry their issue time and expire after STATUS_TOKEN_MAX_AGE_DAYS (the HMAC covers the id AND the issue time, so the age cannot be
// edited). Links issued before this change have no issue time ("legacy"): they stay valid so applicants who already hold one are not locked out.
export const STATUS_TOKEN_MAX_AGE_DAYS = 365;

function macFor(tenantId: string, iat: string): string {
  return hmac(`${tenantId}:${iat}`);
}

export function signStatusToken(tenantId: string, now: Date = new Date()): string {
  const iat = Math.floor(now.getTime() / 1000).toString(36);
  return `${Buffer.from(tenantId).toString("base64url")}.${iat}.${macFor(tenantId, iat)}`;
}

function equalHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export function verifyStatusToken(token: string, now: Date = new Date()): string | null {
  const parts = token.split(".");
  if (parts.length !== 2 && parts.length !== 3) return null;
  let tenantId: string;
  try {
    tenantId = Buffer.from(parts[0], "base64url").toString("utf-8");
  } catch {
    return null;
  }
  if (parts.length === 2) return equalHex(hmac(tenantId), parts[1]) ? tenantId : null; // legacy format (no expiry)
  const iatSeconds = parseInt(parts[1], 36);
  if (!Number.isFinite(iatSeconds)) return null;
  if (!equalHex(macFor(tenantId, parts[1]), parts[2])) return null;
  const ageMs = now.getTime() - iatSeconds * 1000;
  if (ageMs < -5 * 60_000 || ageMs > STATUS_TOKEN_MAX_AGE_DAYS * 86_400_000) return null;
  return tenantId;
}
