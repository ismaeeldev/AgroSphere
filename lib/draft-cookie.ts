// Shared cookie name/options for the signup-wizard draft token, used by save-draft, submit, and
// the get-started page itself (to check for an existing draft on mount) — factored out of
// save-draft/route.ts so non-route-handler code never imports from a route.ts file directly.
export const DRAFT_COOKIE_NAME = "agrosphere.get-started-draft-token";

// Matches the host-only, httpOnly, sameSite=lax convention lib/auth/tenant-auth.ts establishes
// for every session-bearing cookie in this project — the draft token is just as sensitive
// (business registration number, regulatory declaration) as a session token.
export const DRAFT_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 14 * 24 * 60 * 60, // mirrors the 14-day inactivity expiry itself
};
