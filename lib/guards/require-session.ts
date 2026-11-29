import { cache } from "react";
import type { Session } from "next-auth";
import { cookies } from "next/headers";
import { cachedAuth as tenantAuth, signOut as tenantSignOut, tenantSessionCookie } from "../auth/tenant-auth";
import { auth as platformAuth, signOut as platformSignOut, platformSessionCookie } from "../auth/platform-auth";
import { withTenantContext, withPlatformContext } from "../auth-db";
import { prisma } from "../prisma";
import { hashSessionToken } from "../auth/session-token";
import { GuardError } from "./types";
import { isPlatformMfaFresh } from "./require-mfa";
import { guardDataOf } from "./session-guard-data";

// Base guard — the first dimension of SRS 5.1.2's pipeline. Validates a session exists AND that
// the User's sessionVersion hasn't changed since THIS SPECIFIC Session row was created (SRS
// 5.1.6's revocation policy: a mismatch means a password reset/role change/MFA reset happened
// since this session was issued).
//
// CRITICAL, found and fixed during Module 3.4's build: `session.user.sessionVersion` (from
// NextAuth's own session() callback) is NOT a value frozen at login time — tenant-auth.ts's
// session callback re-reads User.sessionVersion LIVE on every call. Comparing that live value
// against another live read (the original, broken version of this function) can never detect
// drift, since both sides are always equal by construction — confirmed directly: two real
// sessions created before a real password reset both still passed this check afterward,
// completely failing to invalidate them. The fix compares the User's current (fresh)
// sessionVersion against Session.sessionVersionAtCreation — a value frozen once, at the moment
// this specific Session row was created (see lib/auth/*-credentials.ts) — never against
// anything read from the `session` object itself.
//
// Returns { session, freshMfaEnabled } — sessionVersion and mfaEnabled are fetched together in
// ONE query inside ONE withTenantContext/withPlatformContext call, never two separate calls, so
// requireMfa (which needs freshMfaEnabled) can reuse this read instead of querying twice. Two
// separate "fresh" reads issued moments apart could reflect different transaction snapshots —
// this function's single query is what makes that reuse actually safe, not just convenient.
async function requireSessionImpl(
  config: "tenant" | "platform"
): Promise<{ session: Session; freshMfaEnabled: boolean; mfaVerified: boolean }> {
  const session = config === "tenant" ? await tenantAuth() : await platformAuth();

  if (!session?.user) {
    const loginPath = config === "tenant" ? "/dashboard/login" : "/super-admin/login";
    throw new GuardError("unauthenticated", "No valid session", { redirectTo: loginPath });
  }

  // Session has no RLS (platform-wide infra table, see Module 3.1's schema comment) — this plain
  // read is safe and intentional, and is the only reliable source for the frozen-at-creation
  // sessionVersion snapshot this check depends on.
  const cookieStore = await cookies();
  const cookieName = config === "tenant" ? tenantSessionCookie.name : platformSessionCookie.name;
  const sessionToken = cookieStore.get(cookieName)?.value;
  // The real tenant auth() already read Session + live User + live Tenant in ONE statement for this very request (get_session_context):
  // use it instead of re-reading. The frozen Session.sessionVersionAtCreation and the LIVE User.sessionVersion both come from that
  // single database read, so revocation is still evaluated against the database on every request.
  const g = guardDataOf(session);
  const sessionRow = g
    ? { sessionVersionAtCreation: g.sessionVersionAtCreation, mfaVerifiedAt: config === "platform" && g.mfaVerifiedAt ? new Date(g.mfaVerifiedAt) : null }
    : sessionToken
    ? await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(sessionToken) }, select: { sessionVersionAtCreation: true, mfaVerifiedAt: true } })
    : null;

  const userId = session.user.id;
  // The tenant session callback (lib/auth/tenant-auth.ts) already re-reads the User row LIVE (sessionVersion, mfaEnabled) inside the same
  // auth() call that produced `session`, moments before this point. Reusing that read saves a second 4-round-trip transaction per guard.
  // Revocation is NOT weakened: the comparison below is still User.sessionVersion (live) against Session.sessionVersionAtCreation (the
  // value FROZEN on the Session row, read separately above), never the session against itself. Impersonation and platform sessions keep
  // their explicit reads unchanged.
  const liveFromSession =
    config === "tenant" && session.user.tenantId && !session.user.isImpersonation && typeof session.user.sessionVersion === "number"
      ? { sessionVersion: session.user.sessionVersion, mfaEnabled: session.user.mfaEnabled === true }
      : null;
  const fresh =
    (g && g.userId === userId ? { sessionVersion: g.sessionVersion, mfaEnabled: g.mfaEnabled } : null) ??
    liveFromSession ??
    (// An impersonating admin's own User row has tenantId NULL, so under the impersonated tenant's RLS context it is invisible
    // (the read returned null -> "session revoked" -> every impersonation landed on /dashboard/login). Read it as the platform.
    config === "tenant" && session.user.tenantId && !session.user.isImpersonation
      ? await withTenantContext(session.user.tenantId, (tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        )
      : await withPlatformContext((tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        ));

  const frozenVersion = sessionRow?.sessionVersionAtCreation;

  if (!fresh || frozenVersion === undefined || frozenVersion === null || fresh.sessionVersion !== frozenVersion) {
    // Password reset / role change / MFA reset happened since this session was issued — force
    // sign-out, not just a silent redirect, so the stale session cookie is actually invalidated.
    if (config === "tenant") await tenantSignOut({ redirect: false });
    else await platformSignOut({ redirect: false });
    const loginPath = config === "tenant" ? "/dashboard/login" : "/super-admin/login";
    throw new GuardError("unauthenticated", "Session revoked (sessionVersion mismatch)", { redirectTo: loginPath });
  }

  // Platform sessions only: has THIS session proved a TOTP code (login-time or enrolment) within the platform MFA window?
  const mfaVerified = config === "platform" && isPlatformMfaFresh(sessionRow?.mfaVerifiedAt);

  return { session, freshMfaEnabled: fresh.mfaEnabled, mfaVerified };
}

// Memoised per request: the dashboard layout guard and each page guard run the same ~12 round trips (session, live user, session row);
// within one render they now share one result. Revocation is still checked on every request, just not repeatedly inside one.
export const requireSession = cache(requireSessionImpl);
