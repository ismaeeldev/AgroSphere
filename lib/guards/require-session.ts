import type { Session } from "next-auth";
import { cookies } from "next/headers";
import { auth as tenantAuth, signOut as tenantSignOut, tenantSessionCookie } from "../auth/tenant-auth";
import { auth as platformAuth, signOut as platformSignOut, platformSessionCookie } from "../auth/platform-auth";
import { withTenantContext, withPlatformContext } from "../auth-db";
import { prisma } from "../prisma";
import { GuardError } from "./types";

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
export async function requireSession(
  config: "tenant" | "platform"
): Promise<{ session: Session; freshMfaEnabled: boolean }> {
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
  const sessionRow = sessionToken
    ? await prisma.session.findUnique({ where: { sessionToken }, select: { sessionVersionAtCreation: true } })
    : null;

  const userId = session.user.id;
  const fresh =
    config === "tenant" && session.user.tenantId
      ? await withTenantContext(session.user.tenantId, (tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        )
      : await withPlatformContext((tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        );

  const frozenVersion = sessionRow?.sessionVersionAtCreation;

  if (!fresh || frozenVersion === undefined || frozenVersion === null || fresh.sessionVersion !== frozenVersion) {
    // Password reset / role change / MFA reset happened since this session was issued — force
    // sign-out, not just a silent redirect, so the stale session cookie is actually invalidated.
    if (config === "tenant") await tenantSignOut({ redirect: false });
    else await platformSignOut({ redirect: false });
    const loginPath = config === "tenant" ? "/dashboard/login" : "/super-admin/login";
    throw new GuardError("unauthenticated", "Session revoked (sessionVersion mismatch)", { redirectTo: loginPath });
  }

  return { session, freshMfaEnabled: fresh.mfaEnabled };
}
