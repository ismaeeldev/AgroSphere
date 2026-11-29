import type { Session } from "next-auth";
import { cookies } from "next/headers";
import { prisma } from "../prisma";
import { tenantSessionCookie } from "../auth/tenant-auth";
import { hashSessionToken } from "../auth/session-token";
import { GuardError } from "./types";

// Second dimension of SRS 5.1.2's pipeline. Compares the session's tenantId (re-derived from the
// verified session, never trusted from a middleware-attached header, per SRS 5.1.5) against the
// tenantId actually resolved for the current subdomain (Module 3.2's getCachedTenant — reused
// here rather than re-implementing an independent query, since that function already correctly
// handles the narrow "runs before any tenant context exists" exception; duplicating it was
// flagged as a real gap in a prior audit pass).
//
// On mismatch: deletes the Session row (genuine logout, not just a redirect while the session
// remains valid in the database) using the SESSION's own tenantId as the RLS context — that's
// the tenant whose Session row is being deleted, not the mismatched subdomain's tenant. The
// caller then redirects to the mismatched subdomain's bare /dashboard/login, discarding any
// original ?redirect= param — this closes a phishing-link vector where a crafted deep link with
// a ?redirect= target could otherwise carry a victim straight to a sensitive page (e.g. billing)
// immediately after their next, correct login. Module 3.5's redirect logic only ever consumes a
// FRESH ?redirect= param from the login page's own current request, never one propagated through
// this mismatch-handling redirect.
// Module 5.4 note: this function needed NO changes to correctly handle impersonation sessions.
// tenant-auth.ts's session callback already exposes session.user.tenantId as the IMPERSONATED
// tenant's id (not the admin's own, always-null, tenantId) when session.user.isImpersonation is
// true — so the comparison below is already comparing the right value. An admin impersonating
// tenant A who somehow ends up on tenant B's subdomain correctly mismatches and has their
// (single) impersonation Session row deleted, exactly like a real tenant user would.
export async function requireTenantMatch(session: Session, resolvedTenantId: string): Promise<void> {
  if (session.user.tenantId === resolvedTenantId) return;

  // SA-A-17: delete ONLY the offending session (the cookie that carried this request), never every Session of the user. For an
  // impersonating admin the user id is the admin's OWN, so the old deleteMany({ userId }) also destroyed their platform session
  // and any other impersonation or login. Session has no RLS, so the plain client is correct.
  const raw = (await cookies()).get(tenantSessionCookie.name)?.value;
  if (raw) await prisma.session.deleteMany({ where: { sessionToken: hashSessionToken(raw), userId: session.user.id } });

  throw new GuardError("tenant_mismatch", "Session tenant does not match resolved tenant", {
    redirectTo: "/dashboard/login",
  });
}
