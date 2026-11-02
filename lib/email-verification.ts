import type { Prisma } from "@prisma/client";
import { withTenantContext } from "./auth-db";
import { generateHashedToken, hashToken } from "./password-reset";
import { sendEmailOrThrow, escapeHtml } from "./resend";

// ============================================================================================
// Module 7.5 (SRS 4.1) — signup email verification.
//
// Token primitive: REUSES lib/password-reset.ts's generateHashedToken/hashToken (Module 3.4's
// function) — never a second generator. Storage: the SEPARATE EmailVerificationToken table (never
// PasswordResetToken). Every lookup here is inside withTenantContext(<subdomain's tenant>) AND
// filtered by purpose = signup_verification, so:
//   - a password-reset token can never verify an email (different table, different lookup),
//   - an email-verification token can never reset a password (lookup_reset_token only reads
//     PasswordResetToken),
//   - a tenant-A link opened on tenant B's subdomain is simply "invalid" (RLS + tenantId filter),
//   - Module 10.5's future email_change tokens can never be consumed by this signup path.
// ============================================================================================

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

/** Inside an existing tenant-context tx: mints a fresh signup_verification token for the user. */
export async function createSignupVerificationTokenTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string
): Promise<string> {
  const { rawToken, hashed } = generateHashedToken();
  await tx.emailVerificationToken.create({
    data: {
      tenantId,
      userId,
      purpose: "signup_verification",
      token: hashed,
      expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
    },
    select: { id: true },
  });
  return rawToken;
}

/**
 * Re-send path (resend endpoint, pending-duplicate signup): supersedes every still-unused
 * signup_verification token for this user (marks them used) and mints a fresh one, in ONE tx — so
 * at most one live verification link exists per account and an older email can't verify later.
 */
export async function rotateSignupVerificationToken(tenantId: string, userId: string): Promise<string> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.emailVerificationToken.updateMany({
      where: { tenantId, userId, purpose: "signup_verification", usedAt: null },
      data: { usedAt: new Date() },
    });
    return createSignupVerificationTokenTx(tx, tenantId, userId);
  });
}

export function verificationUrl(subdomain: string, rawToken: string): string {
  const scheme = process.env.NODE_ENV === "production" ? "https" : "http";
  return `${scheme}://${subdomain}.${ROOT_DOMAIN}/verify-email/confirm?token=${encodeURIComponent(rawToken)}`;
}

/** Throws if Resend reports a failure (sendEmailOrThrow) — callers decide whether that is fatal. */
export async function sendVerificationEmail(params: {
  to: string;
  name: string;
  storeName: string;
  subdomain: string;
  rawToken: string;
}): Promise<void> {
  const url = verificationUrl(params.subdomain, params.rawToken);
  const store = escapeHtml(params.storeName);
  await sendEmailOrThrow({
    to: params.to,
    subject: `Verify your email for ${params.storeName}`,
    html:
      `<p>Hi ${escapeHtml(params.name)},</p>` +
      `<p>Confirm this email address for your ${store} account so you receive order updates and can recover your password.</p>` +
      `<p><a href="${url}">Verify my email</a></p>` +
      `<p>This link expires in 24 hours and can be used once. If you didn't create an account, you can ignore this email.</p>`,
  });
}

export type ConsumeVerificationResult =
  | { ok: true; alreadyVerified: boolean }
  | { ok: false; reason: "invalid" | "expired" | "used" };

/**
 * Consumes a signup_verification token for THIS tenant. Single-use is enforced atomically: the
 * token row is claimed with one conditional UPDATE (`usedAt IS NULL`), so two concurrent clicks
 * can never both succeed. Sets User.emailVerified = now() (only if not already set).
 */
export async function consumeSignupVerificationToken(
  tenantId: string,
  rawToken: string
): Promise<ConsumeVerificationResult> {
  if (typeof rawToken !== "string" || rawToken.length === 0 || rawToken.length > 200) {
    return { ok: false, reason: "invalid" };
  }
  const hashed = hashToken(rawToken);
  return withTenantContext(tenantId, async (tx): Promise<ConsumeVerificationResult> => {
    const row = await tx.emailVerificationToken.findFirst({
      where: { token: hashed, tenantId, purpose: "signup_verification" },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });
    if (!row) return { ok: false, reason: "invalid" };
    if (row.usedAt) return { ok: false, reason: "used" };
    if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };

    const claimed = await tx.emailVerificationToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return { ok: false, reason: "used" };

    const user = await tx.user.findFirst({ where: { id: row.userId, tenantId }, select: { emailVerified: true } });
    if (!user) return { ok: false, reason: "invalid" };
    if (!user.emailVerified) {
      await tx.user.update({ where: { id: row.userId }, data: { emailVerified: new Date() }, select: { id: true } });
    }
    return { ok: true, alreadyVerified: !!user.emailVerified };
  });
}
