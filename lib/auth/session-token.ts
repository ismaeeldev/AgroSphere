import { createHmac } from "node:crypto";
import type { Adapter } from "next-auth/adapters";

// Session tokens at rest (docs/SECURITY-REVIEW.md M-3). The browser cookie (and the impersonation handoff URL) carries the RAW 256-bit
// token; Session.sessionToken stores ONLY HMAC-SHA-256(AUTH_SECRET, raw) as 64 hex chars. A read-only database disclosure (backup,
// replica, SQL read primitive) therefore yields no usable cookie. The hash is computed here in application code and passed to
// get_session_context(), so the SQL function and its one-round-trip performance are unchanged.
//   - HMAC (keyed) rather than bare SHA-256: even a token with low entropy could not be brute-forced offline without the server secret.
//   - Rotating AUTH_SECRET invalidates every session (everyone logs in again): documented in docs/go-live-checklist.md.
//   - The DB lookup is an equality match on a unique index, not an in-process string compare, so a constant-time compare is not needed;
//     the secret never leaves the server and the attacker cannot choose the hashed value's prefix usefully (HMAC output is unpredictable).
const DEV_FALLBACK_KEY = "agrosphere-dev-session-token-key-not-for-production";

function hmacKey(): string {
  const k = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (k) return k;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is required to hash session tokens");
  return DEV_FALLBACK_KEY;
}

export function hashSessionToken(raw: string): string {
  return createHmac("sha256", hmacKey()).update(raw, "utf8").digest("hex");
}

/** Wraps an Auth.js adapter so every method that receives a raw cookie token stores / looks up its hash instead. */
export function withHashedSessionTokens<A extends Adapter>(base: A): A {
  return {
    ...base,
    createSession: (data) => base.createSession!({ ...data, sessionToken: hashSessionToken(data.sessionToken) }),
    getSessionAndUser: (token) => base.getSessionAndUser!(hashSessionToken(token)),
    updateSession: (data) => base.updateSession!({ ...data, sessionToken: hashSessionToken(data.sessionToken!) }),
    deleteSession: (token) => base.deleteSession!(hashSessionToken(token)),
  };
}
