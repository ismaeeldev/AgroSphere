import { randomBytes, createHash } from "crypto";
import bcrypt from "bcryptjs";
import { withTenantContext, withPlatformContext } from "./auth-db";

const TOKEN_EXPIRY_MS = 60 * 60 * 1000; // 1 hour, per SRS 5.1.9 point 2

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

export type CreateResetTokenResult = { rawToken: string; userId: string } | null;

// Tenant-scoped variant — (email, tenantId) lookup per SRS 0.6's uniqueness rule. Returns null
// (not an error) if no matching user exists, so the caller can respond identically whether or
// not the account exists (SRS 5.1.9's account-enumeration protection).
export async function createTenantResetToken(email: string, tenantId: string): Promise<CreateResetTokenResult> {
  const { rawToken, hashed } = generateHashedToken();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

  const userId = await withTenantContext(tenantId, async (tx) => {
    const user = await tx.user.findFirst({ where: { email, tenantId } });
    if (!user) return null;
    await tx.passwordResetToken.create({ data: { userId: user.id, token: hashed, expiresAt } });
    return user.id;
  });

  if (!userId) return null;
  return { rawToken, userId };
}

// Platform variant — email alone, explicitly filtered to tenantId: null. Never just
// `WHERE email = ?` — a bare email match could otherwise incorrectly match a tenant-scoped user
// sharing that email on some other tenant, since SRS 0.6's (email, tenantId) uniqueness is
// per-tenant, not global, for tenant-scoped accounts.
export async function createPlatformResetToken(email: string): Promise<CreateResetTokenResult> {
  const { rawToken, hashed } = generateHashedToken();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

  const userId = await withPlatformContext(async (tx) => {
    const user = await tx.user.findFirst({ where: { email, tenantId: null } });
    if (!user) return null;
    await tx.passwordResetToken.create({ data: { userId: user.id, token: hashed, expiresAt } });
    return user.id;
  });

  if (!userId) return null;
  return { rawToken, userId };
}

export type ConfirmResetResult = { ok: true } | { ok: false; reason: "invalid" | "expired" | "used" };

// Shared confirm logic for both tenant and platform resets — the token hash lookup alone
// identifies the user (via PasswordResetToken.userId), so this function doesn't need to know
// in advance which context (tenant vs. platform) the token belongs to; it resolves that from the
// token row itself, then re-derives the correct context before touching User, per the same RLS
// discipline every guard/query in this project follows.
export async function confirmPasswordReset(rawToken: string, newPassword: string): Promise<ConfirmResetResult> {
  const hashed = hashToken(rawToken);

  // The PasswordResetToken lookup itself can't be tenant-scoped yet (we don't know the tenant
  // until we've found the row) — PasswordResetToken's own RLS policy is join-based through User,
  // so an unscoped query here would return zero rows under RLS the same way an unwrapped User
  // query would. Resolve via a narrow SECURITY DEFINER function (lookup_reset_token), the same
  // pattern Module 3.1 built for Session -> User's identical chicken-and-egg shape.
  const { prisma } = await import("./prisma");
  const tokenRows = await prisma.$queryRaw<
    { id: string; user_id: string; expires_at: Date; used_at: Date | null }[]
  >`SELECT * FROM lookup_reset_token(${hashed})`;
  const tokenRow = tokenRows[0];
  if (!tokenRow) return { ok: false, reason: "invalid" };
  if (tokenRow.used_at !== null) return { ok: false, reason: "used" };
  if (tokenRow.expires_at.getTime() < Date.now()) return { ok: false, reason: "expired" };

  const { resolveUserTenantId } = await import("./auth-db");
  const tenantId = await resolveUserTenantId(tokenRow.user_id);
  const newHash = await bcrypt.hash(newPassword, 10);

  const run = async (tx: Parameters<Parameters<typeof withPlatformContext>[0]>[0]) => {
    await tx.user.update({
      where: { id: tokenRow.user_id },
      data: { passwordHash: newHash, sessionVersion: { increment: 1 } },
    });
    await tx.passwordResetToken.update({ where: { id: tokenRow.id }, data: { usedAt: new Date() } });
  };

  if (tenantId) {
    await withTenantContext(tenantId, run);
  } else {
    await withPlatformContext(run);
  }

  return { ok: true };
}
