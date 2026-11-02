import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { withTenantContext } from "../auth-db";
import { prisma } from "../prisma";
import { adapter, SESSION_MAX_AGE_SECONDS } from "./tenant-auth";

export type TenantLoginResult =
  | { ok: true; sessionToken: string; expires: Date; userId: string }
  | { ok: false };

export type TenantSession = { sessionToken: string; expires: Date };

// A fixed, valid bcrypt hash (cost 10) of a random throwaway string. Compared against when no
// matching user exists, so a "no such account on this tenant" attempt spends the same bcrypt time
// as a "wrong password" attempt — the error TEXT was already identical (Module 7.5 step 4); this
// closes the obvious timing difference too (best-effort, not a hard constant-time guarantee).
const DUMMY_BCRYPT_HASH = "$2b$10$6AKKgsNBYEhUQ17R828S.OHfGjDcPCA1zTYpa9GvosFXoN2yui/Q.";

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
export async function createTenantSession(userId: string, sessionVersion: number): Promise<TenantSession> {
  const sessionToken = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await adapter.createSession!({ sessionToken, userId, expires });
  // Freeze the current sessionVersion onto this Session row — see Session.sessionVersionAtCreation's
  // schema comment for why this snapshot (not a live re-read) is what makes requireSession's
  // revocation check actually detect drift. Session has no RLS, so this plain update is safe.
  await prisma.session.update({ where: { sessionToken }, data: { sessionVersionAtCreation: sessionVersion } });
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

  // Storefront login only admits the customer population (a staff account has no storefront
  // customer identity — lib/storefront/customer-session.ts would render it as a guest anyway).
  // Same generic failure, so this never reveals that a staff account exists for the email.
  if (opts.customersOnly && !isCustomerOnlyRoles(user.roles)) return { ok: false };

  const session = await createTenantSession(user.id, user.sessionVersion);
  return { ok: true, ...session, userId: user.id };
}
