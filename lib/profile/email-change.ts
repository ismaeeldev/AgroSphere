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

export type ConsumeEmailChangeResult =
  | { ok: true; newEmail: string }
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

      // SINGLE atomic write; emailVerified deliberately untouched.
      let updated: number;
      try {
        updated = await tx.$executeRaw`
          UPDATE "User" SET email = ${row.newEmail}, "updatedAt" = now()
          WHERE id = ${row.userId} AND "tenantId" = ${tenantId}`;
      } catch (err) {
        if (/23505|unique/i.test(String((err as Error)?.message))) throw new EmailTakenError();
        throw err;
      }
      if (updated !== 1) return { ok: false, reason: "invalid" };
      return { ok: true, newEmail: row.newEmail };
    });
  } catch (err) {
    if (err instanceof EmailTakenError || /23505|unique/i.test(String((err as Error)?.message))) {
      return { ok: false, reason: "taken" };
    }
    throw err;
  }
}
