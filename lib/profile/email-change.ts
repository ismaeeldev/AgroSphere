import { withTenantContext } from "@/lib/auth-db";
import { generateHashedToken, hashToken } from "@/lib/password-reset";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { VERIFICATION_TOKEN_TTL_MS, verificationUrl } from "@/lib/email-verification";

// Module 10.5 (SRS 4.10.1) - email change. REUSES Module 7.5's EmailVerificationToken table and
// token primitive with purpose = "email_change" and the reserved nullable newEmail column.
// The account's active email changes ONLY inside consumeEmailChangeToken, in one atomic UPDATE.

export type RequestEmailChangeResult =
  | { ok: true; rawToken: string }
  | { ok: false; reason: "exists" | "same" };

/**
 * Tenant-scoped uniqueness re-check + "at most one pending email_change token per user": every
 * unconsumed email_change row for this user is DELETED before the new one is minted (an
 * abandoned earlier request can never resolve to a stale target). One transaction.
 */
export async function requestEmailChange(
  tenantId: string,
  userId: string,
  currentEmail: string,
  newEmail: string
): Promise<RequestEmailChangeResult> {
  if (newEmail.toLowerCase() === currentEmail.toLowerCase()) return { ok: false, reason: "same" };
  return withTenantContext(tenantId, async (tx): Promise<RequestEmailChangeResult> => {
    // Serialise concurrent requests by ONE user (double click, two tabs): without the lock each
    // transaction's DELETE sees none of the others' uncommitted tokens, so all of them commit and
    // several links stay valid, breaking "a second request invalidates the first" (R115). Held until
    // commit; the DELETE below then runs as a fresh READ COMMITTED statement and sees the winner's token.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"email-change:" + tenantId + ":" + userId}))`;
    const clash = await tx.user.findFirst({ where: { tenantId, email: newEmail }, select: { id: true } });
    if (clash) return { ok: false, reason: "exists" };
    await tx.emailVerificationToken.deleteMany({
      where: { tenantId, userId, purpose: "email_change", usedAt: null },
    });
    const { rawToken, hashed } = generateHashedToken();
    await tx.emailVerificationToken.create({
      data: {
        tenantId,
        userId,
        purpose: "email_change",
        token: hashed,
        newEmail,
        expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
      },
      select: { id: true },
    });
    return { ok: true, rawToken };
  });
}

export async function discardEmailChangeToken(tenantId: string, rawToken: string): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.emailVerificationToken.deleteMany({ where: { tenantId, token: hashToken(rawToken), purpose: "email_change" } })
  );
}

export async function sendEmailChangeEmail(params: {
  to: string;
  name: string;
  storeName: string;
  subdomain: string;
  rawToken: string;
}): Promise<void> {
  const url = verificationUrl(params.subdomain, params.rawToken);
  await sendEmailOrThrow({
    to: params.to,
    subject: `Confirm your new email for ${params.storeName}`,
    html:
      `<p>Hi ${escapeHtml(params.name)},</p>` +
      `<p>Confirm this address as the new email for your ${escapeHtml(params.storeName)} account.</p>` +
      `<p><a href="${url}">Confirm new email</a></p>` +
      `<p>Your current email stays active until you confirm. This link expires in 24 hours and can be used once. If you did not ask for this, ignore this email.</p>`,
  });
}

/** F-1050: mask the requested address so the notice to the OLD address does not hand a full new address to a stranger. */
export function maskEmail(e: string): string {
  const [l, d = ""] = e.split("@");
  return `${l.slice(0, 1)}***@${d}`;
}

/** F-1050: security notice for the CURRENT address when someone asks to change it (pure, so it is unit-tested). */
export function buildEmailChangeNotice(params: { name: string; storeName: string; newEmail: string }): { subject: string; html: string } {
  return {
    subject: `Email change requested for your ${params.storeName} account`,
    html:
      `<p>Hi ${escapeHtml(params.name)},</p>` +
      `<p>A request was made to change the email on your ${escapeHtml(params.storeName)} account to ${escapeHtml(maskEmail(params.newEmail))}.</p>` +
      `<p>Your current email stays active until the new address is confirmed. If this was not you, do not confirm anything: reset your password right away and contact the store.</p>`,
  };
}

export async function sendEmailChangeNotice(params: { to: string; name: string; storeName: string; newEmail: string }): Promise<void> {
  const { subject, html } = buildEmailChangeNotice(params);
  await sendEmailOrThrow({ to: params.to, subject, html });
}

export type ConsumeEmailChangeResult =
  | { ok: true; newEmail: string; oldEmail: string | null; name: string }
  | { ok: false; reason: "invalid" | "expired" | "used" | "taken" };

class EmailTakenError extends Error {}

export async function consumeEmailChangeToken(tenantId: string, rawToken: string): Promise<ConsumeEmailChangeResult> {
  if (typeof rawToken !== "string" || rawToken.length === 0 || rawToken.length > 200) {
    return { ok: false, reason: "invalid" };
  }
  const hashed = hashToken(rawToken);
  try {
    return await withTenantContext(tenantId, async (tx): Promise<ConsumeEmailChangeResult> => {
      const row = await tx.emailVerificationToken.findFirst({
        where: { token: hashed, tenantId, purpose: "email_change" },
        select: { id: true, userId: true, newEmail: true, expiresAt: true, usedAt: true },
      });
      if (!row || !row.newEmail) return { ok: false, reason: "invalid" };
      if (row.usedAt) return { ok: false, reason: "used" };
      if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };

      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) return { ok: false, reason: "used" };

      // F-2428: remember the previous address (it gets a notice) and the name for the greeting.
      const before = await tx.user.findFirst({ where: { id: row.userId, tenantId }, select: { email: true, name: true } });
      // F-2429: password-reset links issued to the old address stop working (a shared mailbox must not reset the new owner's password).
      await tx.passwordResetToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: new Date() } });
      // SINGLE atomic write; emailVerified deliberately untouched. F-2428: sessionVersion +1 signs out every existing session (the account
      // email is the login, so a takeover must not keep its session).
      let updated: number;
      try {
        updated = await tx.$executeRaw`
          UPDATE "User" SET email = ${row.newEmail}, "sessionVersion" = "sessionVersion" + 1, "updatedAt" = now()
          WHERE id = ${row.userId} AND "tenantId" = ${tenantId}`;
      } catch (err) {
        if (/23505|unique/i.test(String((err as Error)?.message))) throw new EmailTakenError();
        throw err;
      }
      if (updated !== 1) return { ok: false, reason: "invalid" };
      return { ok: true, newEmail: row.newEmail, oldEmail: before?.email ?? null, name: before?.name ?? "" };
    });
  } catch (err) {
    if (err instanceof EmailTakenError || /23505|unique/i.test(String((err as Error)?.message))) {
      return { ok: false, reason: "taken" };
    }
    throw err;
  }
}
