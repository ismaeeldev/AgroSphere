import { createHmac, randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { resolveUserTenantId, withPlatformContext, withTenantContext } from "@/lib/auth-db";

// DEC-2 (SRS 5.1 addendum): 10 single-use MFA recovery codes per account (platform and tenant staff). Stored ONLY as HMAC-SHA-256
// hashes (keyed with AUTH_SECRET, domain-separated by user id), shown once at enrolment / regeneration. A code is accepted wherever a
// TOTP is accepted for login, step-up, MFA reset and ownership transfer, always THROUGH the same per-account lockout backoff
// (lib/mfa.ts verifyTotpGuarded) and the per-user verify rate limit; each use is audited and e-mailed.

export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // 31 chars, no 0/o/1/i/l; 10 chars ~ 49.5 bits per code
const CODE_LENGTH = 10;

/** Lower-case, strip spaces and dashes. */
export function normalizeRecoveryCode(input: string): string {
  return input.toLowerCase().replace(/[\s-]/g, "");
}

/** True for a string that can only be a recovery code (10 alphanumerics), never a 6-digit TOTP. */
export function isRecoveryCodeShape(input: string): boolean {
  return /^[a-z0-9]{10}$/.test(normalizeRecoveryCode(input));
}

export function formatRecoveryCode(normalized: string): string {
  return `${normalized.slice(0, 5)}-${normalized.slice(5)}`;
}

export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  const out = new Set<string>();
  while (out.size < count) {
    let c = "";
    for (let i = 0; i < CODE_LENGTH; i++) c += ALPHABET[randomInt(ALPHABET.length)];
    out.add(c);
  }
  return [...out].map(formatRecoveryCode);
}

function hmacKey(): string {
  const k = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (k) return k;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is required to hash MFA recovery codes");
  return "agrosphere-dev-recovery-code-key-not-for-production";
}

export function hashRecoveryCode(userId: string, code: string): string {
  return createHmac("sha256", hmacKey()).update(`mfa-recovery:${userId}:${normalizeRecoveryCode(code)}`, "utf8").digest("hex");
}

type RecoveryTx = { mfaRecoveryCode: Pick<typeof prisma.mfaRecoveryCode, "deleteMany" | "createMany"> };

/** Replaces the user's whole set (old codes, used or not, stop working) and returns the new plaintext codes. Pass the caller's tx to make it atomic with the enrolment write. */
export async function replaceRecoveryCodes(userId: string, tx: RecoveryTx = prisma): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
  await tx.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(userId, c) })) });
  return codes;
}

/** Atomically burns one unused code. false = unknown or already used. */
export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  if (!isRecoveryCodeShape(code)) return false;
  const r = await prisma.mfaRecoveryCode.updateMany({ where: { userId, codeHash: hashRecoveryCode(userId, code), usedAt: null }, data: { usedAt: new Date() } });
  return r.count === 1;
}

export async function countUnusedRecoveryCodes(userId: string): Promise<number> {
  return prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
}

/** Audit + e-mail notice for a successful recovery-code use. Never throws (a failed notice must not lock the owner out). */
export async function recordRecoveryCodeUse(userId: string): Promise<void> {
  try {
    const tenantId = await resolveUserTenantId(userId);
    const remaining = await countUnusedRecoveryCodes(userId);
    const run = async (tx: Parameters<Parameters<typeof withPlatformContext>[0]>[0]) => {
      const u = await tx.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
      await tx.auditLog.create({
        data: { actorUserId: userId, actorNameSnapshot: u?.name ?? u?.email ?? "account", tenantId, action: AUDIT_ACTIONS.ACCOUNT_MFA_RECOVERY_CODE_USED, targetType: "User", targetId: userId, metadata: { remaining } },
      });
      return u;
    };
    const u = tenantId ? await withTenantContext(tenantId, run) : await withPlatformContext(run);
    if (u?.email) {
      const { sendEmailOrThrow } = await import("@/lib/resend");
      await sendEmailOrThrow({
        to: u.email,
        subject: "A recovery code was used on your AgroSphere account",
        html: `<p>A one-time MFA recovery code was just used to verify your identity. You have ${remaining} unused code${remaining === 1 ? "" : "s"} left.</p><p>If this was not you, change your password and regenerate your recovery codes immediately.</p>`,
      });
    }
  } catch (err) {
    console.error("recordRecoveryCodeUse failed", err instanceof Error ? err.message : err);
  }
}
