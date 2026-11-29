import type { NextResponse } from "next/server";
import { requireRecentMfa, STEP_UP_COOKIE_NAME } from "./require-recent-mfa";
import { hashSessionToken } from "../auth/session-token";

// Must equal platformSessionCookie.name (lib/auth/platform-auth.ts; asserted by tests/superadmin-a-step-up.test.mts). Duplicated here so this
// pure helper does not pull NextAuth + Prisma into every importer.
export const PLATFORM_SESSION_COOKIE_NAME = "agrosphere.platform-session-token";

/** SA-A-06: the binder a step-up proof is tied to = the stored HMAC of this request's platform session token (null when there is no session cookie). */
export function stepUpBinder(req: Request): string | null {
  const raw = readCookie(req, PLATFORM_SESSION_COOKIE_NAME);
  return raw ? hashSessionToken(raw) : null;
}

// Module 13 (RX5) - request-side wiring of the MFA step-up helper (require-recent-mfa.ts) for the sensitive platform mutations.
// Handlers call `enforceStepUp(req, session.user.id)` AFTER guardSuperAdminRoute (session -> role -> MFA) and BEFORE reading the
// body or touching any data, and return the response when it is non-null. PLATFORM_MFA_STEP_UP=off is the operational kill switch
// (e.g. while the authenticator code dialog is unavailable); every other value, including unset, enforces.
export function stepUpEnforced(): boolean {
  return process.env.PLATFORM_MFA_STEP_UP !== "off";
}

/** Reads one cookie value off a plain Request (works for Request and NextRequest alike). */
export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const raw = part.slice(i + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

/** null = proceed (step-up fresh, or enforcement switched off). Otherwise the 403 `mfa_step_up_required` response to return. */
export function enforceStepUp(req: Request, userId: string | null | undefined): NextResponse | null {
  if (!stepUpEnforced()) return null;
  return requireRecentMfa(userId, readCookie(req, STEP_UP_COOKIE_NAME), stepUpBinder(req));
}
