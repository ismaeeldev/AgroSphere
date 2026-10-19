import type { Session } from "next-auth";
import { auth as tenantAuth, signOut as tenantSignOut } from "../auth/tenant-auth";
import { auth as platformAuth, signOut as platformSignOut } from "../auth/platform-auth";
import { withTenantContext, withPlatformContext } from "../auth-db";
import { GuardError } from "./types";

// Base guard — the first dimension of SRS 5.1.2's pipeline. Validates a session exists AND that
// its sessionVersion matches the current database value (SRS 5.1.6's revocation policy: a
// mismatch means a password reset/role change/MFA reset happened since this session was issued).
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

  const userId = session.user.id;
  const fresh =
    config === "tenant" && session.user.tenantId
      ? await withTenantContext(session.user.tenantId, (tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        )
      : await withPlatformContext((tx) =>
          tx.user.findUnique({ where: { id: userId }, select: { sessionVersion: true, mfaEnabled: true } })
        );

  if (!fresh || fresh.sessionVersion !== session.user.sessionVersion) {
    // Password reset / role change / MFA reset happened since this session was issued — force
    // sign-out, not just a silent redirect, so the stale session cookie is actually invalidated.
    if (config === "tenant") await tenantSignOut({ redirect: false });
    else await platformSignOut({ redirect: false });
    const loginPath = config === "tenant" ? "/dashboard/login" : "/super-admin/login";
    throw new GuardError("unauthenticated", "Session revoked (sessionVersion mismatch)", { redirectTo: loginPath });
  }

  return { session, freshMfaEnabled: fresh.mfaEnabled };
}
