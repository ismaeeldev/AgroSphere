import type { Session } from "next-auth";
import type { Role } from "@prisma/client";
import { cache } from "react";
import { cookies } from "next/headers";
import { auth, tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { hashSessionToken } from "@/lib/auth/session-token";

// Module 7.1 — "is this a logged-in CUSTOMER of this storefront?"
//
// There are exactly TWO NextAuth configs in this project: lib/auth/tenant-auth.ts (shared by the
// Storefront AND the Dashboard, role-scoped) and lib/auth/platform-auth.ts (Super Admin only).
// The Storefront reads the SAME tenant-auth.ts session the Dashboard reads — the two populations
// are distinguished here, by role, not by a separate config. A tenant_owner who opens their own
// storefront has a perfectly valid tenant-auth.ts session, and it must still NOT render as a
// logged-in customer (they see Login/Signup).

// emailVerified (Module 7.5): drives the persistent verification banner. createdAt is optional
// (only the live session callback supplies it) — the legacy profile page's "Farmer since" reads it.
export type StorefrontCustomer = { id: string; name: string; email: string; emailVerified: boolean; createdAt?: string };

// Module 2.2's User.roles[] design: a customer holds either no roles or only `customer`. Any
// other role (tenant staff OR platform) disqualifies the session from the customer population.
const CUSTOMER_LEVEL_ROLES: ReadonlySet<Role> = new Set<Role>(["customer"]);

/**
 * Pure decision function (unit-testable without a request). A session counts as a storefront
 * customer only when ALL hold:
 *  1. it resolved to a live User row (tenant-auth.ts's session callback sets session.user only then),
 *  2. it is NOT an impersonation session (a platform admin's read-only view is never a customer),
 *  3. the user belongs to THIS storefront's tenant (defense-in-depth on top of host-only cookies,
 *     SRS 5.1.4/5.1.5 — the subdomain-resolved tenantId is the authority, never the session's),
 *  4. roles is empty or contains only customer-level markers — no staff/platform role at all.
 */
export function toStorefrontCustomer(
  session: Session | null | undefined,
  storefrontTenantId: string
): StorefrontCustomer | null {
  const user = session?.user;
  if (!user?.id) return null;
  if (user.isImpersonation) return null;
  if (!user.tenantId || user.tenantId !== storefrontTenantId) return null;
  const roles = (user.roles ?? []) as Role[];
  if (roles.some((role) => !CUSTOMER_LEVEL_ROLES.has(role))) return null;
  const createdAt = user.createdAt ? new Date(user.createdAt).toISOString() : undefined;
  return { id: user.id, name: user.name ?? "", email: user.email ?? "", emailVerified: !!user.emailVerified, createdAt };
}

/**
 * Reads the tenant-auth.ts session and applies toStorefrontCustomer. Never throws.
 *
 * Session revocation (SRS 5.1.6 / 5.1.9 step 3 / 6.13 step 5): a password reset (or any other sessionVersion bump) must kill
 * every OTHER open session for the account. tenant-auth's session callback re-reads User.sessionVersion LIVE, so the check is
 * live value vs. the value frozen on THIS Session row at creation (the same comparison lib/guards/require-session.ts makes
 * for the Dashboard). Without it a stolen customer session survived the victim's password reset on /profile, /checkout and
 * every customer API.
 */
async function readStorefrontCustomer(storefrontTenantId: string): Promise<StorefrontCustomer | null> {
  try {
    const session = await auth();
    const token = (await cookies()).get(tenantSessionCookie.name)?.value;
    // SRS 5.1.2 (/checkout and /profile rows): a session whose tenantId does not match the resolved subdomain is force-INVALIDATED
    // (the Session row is deleted - same response as /dashboard/*, lib/guards/require-tenant-match.ts), not merely treated as a guest.
    // Host-only cookies make this unreachable in a browser; it is the defense-in-depth the SRS asks for.
    if (token && session?.user?.id && session.user.tenantId && session.user.tenantId !== storefrontTenantId) {
      await prisma.session.deleteMany({ where: { sessionToken: hashSessionToken(token) } });
      return null;
    }
    const customer = toStorefrontCustomer(session, storefrontTenantId);
    if (!customer) return null;
    const row = token ? await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(token) }, select: { sessionVersionAtCreation: true } }) : null;
    const live = (session?.user as { sessionVersion?: number } | undefined)?.sessionVersion;
    if (!row || row.sessionVersionAtCreation === null || row.sessionVersionAtCreation !== live) return null;
    return customer;
  } catch (err) {
    console.error("[storefront] session read failed; rendering as guest", err);
    return null;
  }
}

/**
 * SF2 perf: deduped per request. The layout, the page and every helper that asks "who is this customer?" used to repeat the
 * auth() + Session lookups (3 Neon round trips each time); React cache() makes them share one result within a single render.
 */
export const getStorefrontCustomer = cache(readStorefrontCustomer);
