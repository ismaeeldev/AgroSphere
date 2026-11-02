// A freshly-generated TOTP secret is held here, encrypted, between /api/platform/mfa/setup
// (generates it + renders the QR) and /api/platform/mfa/verify (the user proves they scanned it
// correctly) — NEVER written to User.mfaSecret until verification actually succeeds. Writing an
// unverified secret straight to the DB would risk enrolling a secret the user never actually
// captured (e.g. they refreshed before scanning), silently locking them out on their next login.
export const MFA_PENDING_COOKIE_NAME = "agrosphere.platform-mfa-pending-secret";

// Same host-only/httpOnly/sameSite=lax convention as lib/draft-cookie.ts — this secret is exactly
// as sensitive as a password and gets the same handling discipline.
export const MFA_PENDING_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 10 * 60, // 10 minutes — a pending, unverified enrollment should not linger indefinitely
};
