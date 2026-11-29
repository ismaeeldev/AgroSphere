import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { DUMMY_PASSWORD_HASH } from "@/lib/auth/password-hash";
import { withPlatformContext } from "../auth-db";
import { prisma } from "../prisma";
import { decrypt } from "../encryption";
import { verifyTotpGuarded } from "../mfa";
import { adapter } from "./platform-auth";
import { PLATFORM_SESSION_POLICY, initialSessionTimes } from "./session-policy";
import { hashSessionToken } from "./session-token";

export type PlatformLoginResult =
  | { ok: true; sessionToken: string; expires: Date }
  // mfaRequired: password was correct but the account has TOTP enrolled and no (valid) code was supplied - NO session is created.
  | { ok: false; mfaRequired?: true; throttled?: { retryAfterSeconds: number } };

// Same fixed dummy hash as tenant-credentials.ts: an unknown platform email must spend the same bcrypt time as a wrong password
// (audit B-002: this path returned immediately, so response time revealed which emails are platform accounts).
const DUMMY_BCRYPT_HASH = DUMMY_PASSWORD_HASH;

// Email ALONE, no tenantId — platform accounts have tenantId = null and SRS 0.6 states
// platform-role email is globally unique (enforced by Module 2.2's partial unique index).
export async function platformCredentialsLogin(email: string, password: string, totp?: string): Promise<PlatformLoginResult> {
  const user = await withPlatformContext((tx) => tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, tenantId: null } }));
  if (!user || !user.passwordHash) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    return { ok: false };
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { ok: false };

  // Reject any user whose roles don't include platform_owner/platform_staff, even if
  // email/password matched — this config must never authenticate a tenant-scoped user. (The
  // tenantId:null lookup above already excludes tenant-scoped accounts, but this check is kept
  // independent of that, in case a future module ever relaxes the tenantId filter for some other
  // reason — this exclusion must never become implicit-only.)
  const isPlatformRole = user.roles.some((r) => r === "platform_owner" || r === "platform_staff");
  if (!isPlatformRole) return { ok: false };

  // Enrolled platform accounts must present a valid TOTP code to obtain a session (SRS 5.1.6a "enforced at /super-admin/login").
  // Accounts that have not enrolled yet still get a password-only session so they can reach /super-admin/mfa-setup.
  let mfaVerifiedAt: Date | null = null;
  if (user.mfaEnabled) {
    if (!totp) return { ok: false, mfaRequired: true };
    let secret: string;
    try {
      if (!user.mfaSecret) throw new Error("no secret");
      secret = decrypt(user.mfaSecret);
    } catch {
      return { ok: false };
    }
    const guard = await verifyTotpGuarded(secret, totp, user.id, undefined, { allowRecovery: true });
    if (guard.status === "locked") return { ok: false, throttled: { retryAfterSeconds: guard.retryAfterSeconds } };
    if (guard.status !== "ok") return { ok: false, mfaRequired: true, ...(guard.retryAfterSeconds > 0 ? { throttled: { retryAfterSeconds: guard.retryAfterSeconds } } : {}) };
    mfaVerifiedAt = new Date();
  }

  const sessionToken = randomBytes(32).toString("hex");
  const { expires, absoluteExpiresAt } = initialSessionTimes(PLATFORM_SESSION_POLICY);
  await adapter.createSession!({ sessionToken, userId: user.id, expires });
  // Freeze the current sessionVersion onto this Session row — see tenant-credentials.ts's
  // identical comment / Session.sessionVersionAtCreation's schema comment for why.
  await prisma.session.update({ where: { sessionToken: hashSessionToken(sessionToken) }, data: { sessionVersionAtCreation: user.sessionVersion, mfaVerifiedAt, absoluteExpiresAt, idleTimeoutSeconds: PLATFORM_SESSION_POLICY.idleSeconds } });

  return { ok: true, sessionToken, expires };
}
