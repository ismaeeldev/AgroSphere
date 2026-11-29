import type { Prisma } from "@prisma/client";
import { withSubdomainEmailContext } from "@/lib/demo/order-context";
import { withTenantContext } from "./auth-db";
import { generateHashedToken, hashToken } from "./password-reset";
import { sendEmailOrThrow, escapeHtml } from "./resend";
import { hashSessionToken } from "@/lib/auth/session-token";
import { schemeFor } from "@/lib/tenant-host";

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
  const scheme = schemeFor(ROOT_DOMAIN);
  return `${scheme}://${subdomain}.${ROOT_DOMAIN}/verify-email/confirm?token=${encodeURIComponent(rawToken)}`;
}

/** Throws if Resend reports a failure (sendEmailOrThrow) — callers decide whether that is fatal. */
async function sendVerificationEmailInner(params: {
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
  | { ok: true; alreadyVerified: boolean; credentialsReset: boolean }
  | { ok: false; reason: "invalid" | "expired" | "used" };

/**
 * Consumes a signup_verification token for THIS tenant. Single-use is enforced atomically: the
 * token row is claimed with one conditional UPDATE (`usedAt IS NULL`), so two concurrent clicks
 * can never both succeed. Sets User.emailVerified = now() (only if not already set).
 *
 * B-009 (signup pre-hijack): until this moment nobody has proven they own the mailbox, so a password / session created while the
 * account was UNVERIFIED may belong to someone else (an attacker who signed up with the victim's address). On the first verification
 * every session of the account is therefore revoked (sessionVersion bump). The one exception is the session the verifying browser
 * presents (the signer, in the same browser, who just clicked the emailed link): it is kept and re-stamped. If NO session of the
 * account is presented, the password is cleared as well (the owner sets one through "Forgot password", which proves mailbox
 * control again); responses stay enumeration-safe because signup still answers identically for existing addresses.
 */
export async function consumeSignupVerificationToken(
  tenantId: string,
  rawToken: string,
  presentedSessionToken: string | null = null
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
    if (user.emailVerified) return { ok: true, alreadyVerified: true, credentialsReset: false };
    const own = presentedSessionToken
      ? await tx.session.findFirst({ where: { userId: row.userId, sessionToken: hashSessionToken(presentedSessionToken), expires: { gt: new Date() } }, select: { id: true } })
      : null;
    const updated = await tx.user.update({
      where: { id: row.userId },
      data: { emailVerified: new Date(), sessionVersion: { increment: 1 }, ...(own ? {} : { passwordHash: null }) },
      select: { sessionVersion: true },
    });
    await tx.session.deleteMany({ where: { userId: row.userId, ...(own ? { id: { not: own.id } } : {}) } });
    if (own) await tx.session.update({ where: { id: own.id }, data: { sessionVersionAtCreation: updated.sessionVersion } });
    return { ok: true, alreadyVerified: false, credentialsReset: !own };
  });
}

export const sendVerificationEmail = withSubdomainEmailContext(sendVerificationEmailInner);

// SECURITY-REVIEW L-6: signup never reveals that an email already has an account (the HTTP response is identical). Instead the
// existing account holder gets this notice with links to sign in / reset the password. It carries no token.
async function sendAccountExistsNoticeInner(params: { to: string; name: string; storeName: string; subdomain: string }): Promise<void> {
  const base = `${schemeFor(ROOT_DOMAIN)}://${params.subdomain}.${ROOT_DOMAIN}`;
  const store = escapeHtml(params.storeName);
  await sendEmailOrThrow({
    to: params.to,
    subject: `You already have an account with ${params.storeName}`,
    html:
      `<p>Hi ${escapeHtml(params.name)},</p>` +
      `<p>Someone (hopefully you) just tried to create a ${store} account with this email address, but one already exists.</p>` +
      `<p><a href="${base}/login">Sign in</a> or <a href="${base}/forgot-password">reset your password</a> if you have forgotten it.</p>` +
      `<p>If this wasn't you, no action is needed: your account was not changed.</p>`,
  });
}
export const sendAccountExistsNotice = withSubdomainEmailContext(sendAccountExistsNoticeInner);

// F-2428: the previous address is told when the account email changes (a takeover is otherwise silent). No token, no link to act on.
async function sendEmailChangedNoticeInner(params: { to: string; name: string; newEmail: string; subdomain: string }): Promise<void> {
  const base = `${schemeFor(ROOT_DOMAIN)}://${params.subdomain}.${ROOT_DOMAIN}`;
  await sendEmailOrThrow({
    to: params.to,
    subject: "Your account email address was changed",
    html:
      `<p>Hi ${escapeHtml(params.name)},</p>` +
      `<p>The email address on your account was changed to ${escapeHtml(params.newEmail)}. You will no longer receive account mail at this address.</p>` +
      `<p>If this was not you, <a href="${base}/forgot-password">reset your password</a> straight away and contact the store.</p>`,
  });
}
export const sendEmailChangedNotice = withSubdomainEmailContext(sendEmailChangedNoticeInner);
