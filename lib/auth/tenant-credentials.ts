import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { withTenantContext } from "../auth-db";
import { prisma } from "../prisma";
import { adapter, SESSION_MAX_AGE_SECONDS } from "./tenant-auth";

export type TenantLoginResult =
  | { ok: true; sessionToken: string; expires: Date }
  | { ok: false };

// (email, tenantId) scoped credential check + manual database Session creation — see
// tenant-auth.ts's header comment for why this exists outside NextAuth's own Credentials
// provider. The caller (app/api/auth/credentials-login/route.ts) must set the returned
// sessionToken as the tenantSessionCookie's value.
export async function tenantCredentialsLogin(
  email: string,
  password: string,
  tenantId: string
): Promise<TenantLoginResult> {
  const user = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { email, tenantId } }));
  if (!user || !user.passwordHash) return { ok: false };

  // bcrypt's own compare() is timing-safe — never a manual === string comparison on a hash.
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { ok: false };

  // A platform-role account (tenantId null) must never authenticate through this path, even if
  // somehow matched above — defense in depth, independent of the (email, tenantId) lookup's
  // implicit exclusion of null-tenantId rows.
  if (user.tenantId === null) return { ok: false };

  const sessionToken = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await adapter.createSession!({ sessionToken, userId: user.id, expires });
  // Freeze the current sessionVersion onto this Session row — see Session.sessionVersionAtCreation's
  // schema comment for why this snapshot (not a live re-read) is what makes requireSession's
  // revocation check actually detect drift. Session has no RLS, so this plain update is safe.
  await prisma.session.update({ where: { sessionToken }, data: { sessionVersionAtCreation: user.sessionVersion } });

  return { ok: true, sessionToken, expires };
}
