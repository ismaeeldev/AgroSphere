import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { withPlatformContext } from "../auth-db";
import { prisma } from "../prisma";
import { adapter, SESSION_MAX_AGE_SECONDS } from "./platform-auth";

export type PlatformLoginResult =
  | { ok: true; sessionToken: string; expires: Date }
  | { ok: false };

// Email ALONE, no tenantId — platform accounts have tenantId = null and SRS 0.6 states
// platform-role email is globally unique (enforced by Module 2.2's partial unique index).
export async function platformCredentialsLogin(email: string, password: string): Promise<PlatformLoginResult> {
  const user = await withPlatformContext((tx) => tx.user.findFirst({ where: { email, tenantId: null } }));
  if (!user || !user.passwordHash) return { ok: false };

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { ok: false };

  // Reject any user whose roles don't include platform_owner/platform_staff, even if
  // email/password matched — this config must never authenticate a tenant-scoped user. (The
  // tenantId:null lookup above already excludes tenant-scoped accounts, but this check is kept
  // independent of that, in case a future module ever relaxes the tenantId filter for some other
  // reason — this exclusion must never become implicit-only.)
  const isPlatformRole = user.roles.some((r) => r === "platform_owner" || r === "platform_staff");
  if (!isPlatformRole) return { ok: false };

  const sessionToken = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await adapter.createSession!({ sessionToken, userId: user.id, expires });
  // Freeze the current sessionVersion onto this Session row — see tenant-credentials.ts's
  // identical comment / Session.sessionVersionAtCreation's schema comment for why.
  await prisma.session.update({ where: { sessionToken }, data: { sessionVersionAtCreation: user.sessionVersion } });

  return { ok: true, sessionToken, expires };
}
