import { randomBytes, createHash } from "crypto";
import { STAFF_ROLES } from "./staff-roles";
import bcrypt from "bcryptjs";
import { hashPassword } from "@/lib/auth/password-hash";
import { withTenantContext, withPlatformContext } from "./auth-db";
import { AUDIT_ACTIONS } from "./audit-actions";
import { checkNewPasswordPolicy } from "./password-policy";

const TOKEN_EXPIRY_MS = 60 * 60 * 1000; // 1 hour, per SRS 5.1.9 point 2
/** SD-110: the owner's first password-set (approval INVITE) lives as long as a staff invite (SRS 2.1.2: 72 h); forgot-password stays 1 h. */
export const INVITE_TOKEN_EXPIRY_MS = 72 * 60 * 60 * 1000;

// The raw token is only ever emailed to the user, never persisted — hashed (SHA-256, a fast,
// deterministic hash suitable for a lookup-by-value use case, unlike bcrypt's intentionally slow
// password hashing) before storage, so a database leak doesn't expose usable reset tokens.
//
// Exported (Module 7.5): this token-generation/hashing primitive is THE single implementation for
// every emailed single-use token in the project. lib/email-verification.ts reuses these two
// FUNCTIONS against its own, separate EmailVerificationToken table — never a second generator.
export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** 32 random bytes (hex) + its SHA-256 hash. Email the raw value; persist only the hash. */
export function generateHashedToken(): { rawToken: string; hashed: string } {
  const rawToken = randomBytes(32).toString("hex");
  return { rawToken, hashed: hashToken(rawToken) };
}

export type CreateResetTokenResult = { rawToken: string; userId: string; name: string; roles: string[] } | null;

const isPlatformRole = (roles: readonly string[]) => roles.some((r) => r === "platform_owner" || r === "platform_staff");

type Tx = Parameters<Parameters<typeof withPlatformContext>[0]>[0];

// A new link kills every older still-open one for that user (the newest email is the only valid link).
async function issueToken(tx: Tx, userId: string, hashed: string, expiresAt: Date) {
  const now = new Date();
  await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });
  await tx.passwordResetToken.create({ data: { userId, token: hashed, expiresAt } });
}

// Tenant-scoped variant: (email, tenantId) lookup per SRS 0.6's uniqueness rule. Returns null
// (not an error) if no matching user exists, so the caller can respond identically whether or
// not the account exists (SRS 5.1.9's account-enumeration protection). A removed staff member (roles = [])
// holds no account any more and gets no link.
export async function createTenantResetToken(email: string, tenantId: string, opts: { ttlMs?: number } = {}): Promise<CreateResetTokenResult> {
  const { rawToken, hashed } = generateHashedToken();
  const expiresAt = new Date(Date.now() + (opts.ttlMs ?? TOKEN_EXPIRY_MS));

  const found = await withTenantContext(tenantId, async (tx) => {
    const user = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, tenantId } });
    if (!user || user.roles.length === 0) return null;
    await issueToken(tx, user.id, hashed, expiresAt);
    return { userId: user.id, name: user.name, roles: user.roles as string[] };
  });

  if (!found) return null;
  return { rawToken, ...found };
}

// Platform variant: email alone, explicitly filtered to tenantId: null AND a platform role. Never just
// a bare email match, which could match a tenant-scoped user sharing that email on some other tenant
// (SRS 0.6's (email, tenantId) uniqueness is per tenant). Case-insensitive, like platform login.
export async function createPlatformResetToken(email: string): Promise<CreateResetTokenResult> {
  const { rawToken, hashed } = generateHashedToken();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

  const found = await withPlatformContext(async (tx) => {
    const user = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, tenantId: null } });
    if (!user || !isPlatformRole(user.roles)) return null;
    await issueToken(tx, user.id, hashed, expiresAt);
    return { userId: user.id, name: user.name, roles: user.roles as string[] };
  });

  if (!found) return null;
  return { rawToken, ...found };
}

export type ResetAudienceScope = { kind: "tenant"; tenantId: string } | { kind: "platform" };
export type ConfirmResetResult =
  | { ok: true; userId: string; tenantId: string | null; email: string; name: string; roles: string[] }
  | { ok: false; reason: "invalid" | "expired" | "used" | "same_password" | "weak_password"; message?: string };

// Shared confirm logic for tenant and platform resets. The token hash identifies the user (PasswordResetToken.userId);
// `scope` is the audience the route serves, and a token that belongs to the other audience (a platform token on a tenant
// host, a tenant token on another tenant's host, or on the platform route) is "invalid": the link only works on the host it
// was emailed for.
export async function confirmPasswordReset(rawToken: string, newPassword: string, scope: ResetAudienceScope): Promise<ConfirmResetResult> {
  const hashed = hashToken(rawToken);

  // The PasswordResetToken lookup can't be tenant-scoped yet (we don't know the tenant until we've found the row): resolve
  // via the narrow SECURITY DEFINER function lookup_reset_token (same pattern as Session -> User in Module 3.1).
  const { prisma } = await import("./prisma");
  const tokenRows = await prisma.$queryRaw<
    { id: string; user_id: string; expires_at: Date; used_at: Date | null }[]
  >`SELECT * FROM lookup_reset_token(${hashed})`;
  const tokenRow = tokenRows[0];
  if (!tokenRow) return { ok: false, reason: "invalid" };

  const { resolveUserTenantId } = await import("./auth-db");
  const tenantId = await resolveUserTenantId(tokenRow.user_id);
  if (scope.kind === "tenant" ? tenantId !== scope.tenantId : tenantId !== null) return { ok: false, reason: "invalid" };

  if (tokenRow.used_at !== null) return { ok: false, reason: "used" };
  if (tokenRow.expires_at.getTime() < Date.now()) return { ok: false, reason: "expired" };

  const newHash = await hashPassword(newPassword); // same cost as signup / invite / account change (F-2020); computed outside the DB transaction
  const run = async (tx: Tx): Promise<ConfirmResetResult> => {
    const user = await tx.user.findUnique({ where: { id: tokenRow.user_id }, select: { email: true, name: true, roles: true, passwordHash: true, emailVerified: true } });
    if (!user) return { ok: false, reason: "invalid" };
    if (scope.kind === "platform" && !isPlatformRole(user.roles)) return { ok: false, reason: "invalid" };
    if (scope.kind === "tenant" && user.roles.length === 0) return { ok: false, reason: "invalid" };
    // Audit C-006 (same class as C-001/SD-220): dashboard staff need the 12-char minimum on the reset path too (customers keep 8).
    if (scope.kind === "tenant" && newPassword.length < 12 && (user.roles as string[]).some((r) => (STAFF_ROLES as readonly string[]).includes(r))) {
      return { ok: false, reason: "weak_password", message: "Staff passwords must be at least 12 characters." };
    }
    const policy = checkNewPasswordPolicy(newPassword, user.email);
    if (!policy.ok) return { ok: false, reason: "weak_password", message: policy.message };
    // Same password as today: refused WITHOUT consuming the link, so the person can simply pick another one.
    if (user.passwordHash && (await bcrypt.compare(newPassword, user.passwordHash))) return { ok: false, reason: "same_password" };

    // Atomic single-use claim: the lookup above is a plain read, so concurrent confirms of one link would all pass it.
    // Only the request that flips usedAt from NULL wins; the others see count 0 and change nothing.
    const claimed = await tx.passwordResetToken.updateMany({ where: { id: tokenRow.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) return { ok: false, reason: "used" };
    await tx.user.update({
      where: { id: tokenRow.user_id },
      data: {
        passwordHash: newHash,
        sessionVersion: { increment: 1 },
        // The emailed link proves mailbox control, so an unverified user becomes verified. mfaEnabled / mfaSecret are NEVER touched:
        // a reset must not become an MFA bypass (the next sign-in still asks for the authenticator code).
        ...(user.emailVerified === null ? { emailVerified: new Date() } : {}),
      },
    });
    // Every other still-open reset link for this account dies with the password it was meant to change, and every session row goes
    // (sessionVersion already invalidates them; deleting the rows makes revocation visible and immediate).
    await tx.passwordResetToken.updateMany({ where: { userId: tokenRow.user_id, usedAt: null }, data: { usedAt: new Date() } });
    await tx.session.deleteMany({ where: { userId: tokenRow.user_id } });
    await tx.auditLog.create({
      data: {
        actorUserId: tokenRow.user_id,
        actorNameSnapshot: user.name || user.email,
        tenantId,
        action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
        targetType: "User",
        targetId: tokenRow.user_id,
        metadata: { audience: scope.kind },
      },
    });
    return { ok: true, userId: tokenRow.user_id, tenantId, email: user.email, name: user.name, roles: user.roles as string[] };
  };

  return tenantId ? withTenantContext(tenantId, run) : withPlatformContext(run);
}
