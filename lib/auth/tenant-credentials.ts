import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { DUMMY_PASSWORD_HASH } from "@/lib/auth/password-hash";
import type { Role } from "@prisma/client";
import { withTenantContext } from "../auth-db";
import { prisma } from "../prisma";
import { adapter } from "./tenant-auth";
import { initialSessionTimes, tenantSessionPolicyForRoles, type SessionPolicy } from "./session-policy";
import { hashSessionToken } from "./session-token";
import { currentDeviceInfo } from "./device-info";

export type TenantLoginResult =
  | { ok: true; sessionToken: string; expires: Date; userId: string }
  | { ok: false };

export type TenantSession = { sessionToken: string; expires: Date };

// Compared against when no
// matching user exists, so a "no such account on this tenant" attempt spends the same bcrypt time
// as a "wrong password" attempt — the error TEXT was already identical (Module 7.5 step 4); this
// closes the obvious timing difference too (best-effort, not a hard constant-time guarantee).
const DUMMY_BCRYPT_HASH = DUMMY_PASSWORD_HASH;

// Module 2.2's User.roles[] model: a storefront customer holds no roles or only `customer` (the same
// rule lib/storefront/customer-session.ts applies when READING a session).
export function isCustomerOnlyRoles(roles: readonly Role[]): boolean {
  return roles.every((r) => r === "customer");
}

/**
 * Creates the database Session row for an already-authenticated tenant user — the SAME mechanism
 * every tenant login uses (see tenant-auth.ts's header comment for why this is not NextAuth's own
 * Credentials flow). The caller sets the returned sessionToken as tenantSessionCookie's value.
 * Extracted (Module 7.5) so customer signup can sign the new customer in without re-checking a
 * password it just hashed.
 */
export async function createTenantSession(userId: string, sessionVersion: number, roles: readonly Role[] = []): Promise<TenantSession> {
  // DEC-3: staff 2 h idle / 7 d absolute; customers (no roles, or only `customer`) 30 d sliding / 90 d absolute.
  const policy: SessionPolicy = tenantSessionPolicyForRoles(roles);
  const sessionToken = randomBytes(32).toString("hex");
  const { expires, absoluteExpiresAt } = initialSessionTimes(policy);
  await adapter.createSession!({ sessionToken, userId, expires });
  // Freeze the current sessionVersion onto this Session row — see Session.sessionVersionAtCreation's
  // schema comment for why this snapshot (not a live re-read) is what makes requireSession's
  // revocation check actually detect drift. Session has no RLS, so this plain update is safe.
  const device = await currentDeviceInfo();
  const now = new Date();
  await prisma.session.update({ where: { sessionToken: hashSessionToken(sessionToken) }, data: { sessionVersionAtCreation: sessionVersion, absoluteExpiresAt, idleTimeoutSeconds: policy.idleSeconds, deviceLabel: device.deviceLabel, ipMasked: device.ipMasked, createdAt: now, lastSeenAt: now } });
  return { sessionToken, expires };
}

// (email, tenantId) scoped credential check + manual database Session creation — see
// tenant-auth.ts's header comment for why this exists outside NextAuth's own Credentials
// provider. Callers: app/api/auth/credentials-login/route.ts (Dashboard staff) and
// app/api/customer/login/route.ts (Storefront customers, `customersOnly: true`). Every failure
// mode returns the SAME `{ ok: false }` — callers must map it to one generic message.
export async function tenantCredentialsLogin(
  email: string,
  password: string,
  tenantId: string,
  opts: { customersOnly?: boolean } = {}
): Promise<TenantLoginResult> {
  const user = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { email, tenantId } }));
  if (!user || !user.passwordHash) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    return { ok: false };
  }

  // bcrypt's own compare() is timing-safe — never a manual === string comparison on a hash.
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { ok: false };

  // A platform-role account (tenantId null) must never authenticate through this path, even if
  // somehow matched above — defense in depth, independent of the (email, tenantId) lookup's
  // implicit exclusion of null-tenantId rows.
  if (user.tenantId === null) return { ok: false };

  // SRS 3.1.4: a removed staff member keeps their User row (roles = []) for audit attribution only; they hold
  // no role at all, so they must not be able to open a session (qa16h3a).
  if (user.roles.length === 0) return { ok: false };

  // Storefront login only admits the customer population (a staff account has no storefront
  // customer identity — lib/storefront/customer-session.ts would render it as a guest anyway).
  // Same generic failure, so this never reveals that a staff account exists for the email.
  if (opts.customersOnly && !isCustomerOnlyRoles(user.roles)) return { ok: false };

  const session = await createTenantSession(user.id, user.sessionVersion, user.roles);
  return { ok: true, ...session, userId: user.id };
}
