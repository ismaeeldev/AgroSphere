import type { Session } from "next-auth";
import type { Role } from "@prisma/client";
import { auth } from "@/lib/auth/tenant-auth";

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

/** Reads the tenant-auth.ts session and applies toStorefrontCustomer. Never throws. */
export async function getStorefrontCustomer(storefrontTenantId: string): Promise<StorefrontCustomer | null> {
  try {
    return toStorefrontCustomer(await auth(), storefrontTenantId);
  } catch (err) {
    console.error("[storefront] session read failed; rendering as guest", err);
    return null;
  }
}
