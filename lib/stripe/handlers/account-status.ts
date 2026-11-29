import type Stripe from "stripe";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { invalidatePaymentReadinessByAccount } from "@/lib/checkout/readiness";
import { prisma } from "@/lib/prisma";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { evaluateAccount } from "../account-status";
import { getStripe } from "../client";
import { writeOutbox } from "@/lib/notifications/outbox";
import { logErr, payLog } from "@/lib/payments/log-err";

// Module 8.1 (SRS 5.2.3). Plain exported function — Module 8.3's shared webhook route imports and
// calls it; nothing here registers itself anywhere. Handles `account.updated` (both the
// restriction AND recovery directions) and `account.application.deauthorized`.
//
// Connected-account id: for account.updated, data.object IS the Account. For
// account.application.deauthorized, data.object is the *Application*; the connected account's id
// is the event's top-level `account` field. `event.account` is preferred for both.

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

export async function handleAccountStatusWebhook(event: Stripe.Event): Promise<void> {
  if (event.type === "account.updated") {
    const snapshot = event.data.object as Stripe.Account;
    const accountId = event.account ?? snapshot.id;
    // Module 8 audit L1: Stripe does not guarantee event ordering, so the (possibly stale) event
    // snapshot is never trusted - evaluate the account's CURRENT state. A failed retrieve throws,
    // so the job is retried rather than acting on the snapshot.
    const account = await getStripe().accounts.retrieve(accountId);
    const health = evaluateAccount(account);
    // Audit B U-5: observational columns for the platform's Connect health view. Never allowed to fail the webhook.
    await prisma
      .$executeRaw`UPDATE "Tenant" SET "stripeLastAccountEventAt" = now(), "stripeDisabledReason" = ${account.requirements?.disabled_reason ?? null}, "stripeDeauthorizedAt" = NULL WHERE ("stripeConnectAccountIdHash" = ${accountIdHash(accountId)} OR "stripeConnectAccountId" = ${accountId})`
      .catch(() => payLog.warn("[account-status] observability columns not updated"));
    await prisma.tenant.updateMany({
      where: accountIdWhere(accountId),
      data: { stripeDetailsSubmitted: Boolean(account.details_submitted) },
    });
    // Module 8 audit B5: a merely `pending` capability is "verifying", not a restriction, so it
    // never flips a complete tenant off nor sends the "restricted" e-mail.
    if (health.restricted) {
      await markRestricted(accountId, "restricted", event.id);
    } else if (health.complete) {
      // RECOVERY (or first completion): capabilities active + no disabled_reason + details submitted.
      await prisma.tenant.updateMany({
        where: { ...accountIdWhere(accountId), stripeOnboardingComplete: false },
        data: { stripeOnboardingComplete: true },
      });
    }
    // else: mid-onboarding or still verifying — no state change.
    await invalidatePaymentReadinessByAccount(accountId);
    return;
  }

  if (event.type === "account.application.deauthorized") {
    const accountId = event.account;
    if (!accountId) return;
    // Module 8 audit B1: also forget that details were submitted, so the dashboard shows the
    // reconnect action ("Connect Now"), not "Review Account". The dead account id is kept: the
    // connect route detects it from Stripe, resets it and onboards a fresh account.
    await markRestricted(accountId, "deauthorized", event.id);
    await prisma
      .$executeRaw`UPDATE "Tenant" SET "stripeLastAccountEventAt" = now(), "stripeDeauthorizedAt" = now() WHERE ("stripeConnectAccountIdHash" = ${accountIdHash(accountId)} OR "stripeConnectAccountId" = ${accountId})`
      .catch(() => payLog.warn("[account-status] observability columns not updated"));
    await prisma.tenant.updateMany({
      where: accountIdWhere(accountId),
      data: { stripeOnboardingComplete: false, stripeDetailsSubmitted: false },
    });
    await invalidatePaymentReadinessByAccount(accountId);
  }
}

async function markRestricted(accountId: string, kind: "restricted" | "deauthorized", eventId: string): Promise<void> {
  // Conditional flip: only a tenant that is CURRENTLY complete transitions (count === 1). That
  // makes the owner notification fire once per genuine true->false transition — repeated/related
  // events find the field already false and send nothing, and a tenant still mid-onboarding (never
  // complete) is never emailed a "needs attention" message. (Cross-event dedup proper is 8.3's.)
  const { count } = await prisma.tenant.updateMany({
    where: { ...accountIdWhere(accountId), stripeOnboardingComplete: true },
    data: { stripeOnboardingComplete: false },
  });
  if (count === 0) return;

  const tenant = await prisma.tenant.findFirst({
    where: accountIdWhere(accountId),
    select: { id: true, name: true, subdomain: true, ownerEmail: true, ownerName: true },
  });
  if (!tenant?.ownerEmail) {
    payLog.error(`[stripe] ${kind} for ${accountId}: tenant has no ownerEmail — owner not notified.`);
    return;
  }
  const scheme = process.env.NODE_ENV === "production" ? "https" : "http";
  const url = `${scheme}://${tenant.subdomain}.${ROOT_DOMAIN}/dashboard/billing`;
  const payload: AccountStatusEmailParams = {
    to: tenant.ownerEmail,
    ownerName: tenant.ownerName ?? null,
    tenantName: tenant.name,
    url,
    kind,
  };
  try {
    await sendAccountStatusEmail(payload);
  } catch (err) {
    // State is already flipped (the safety-critical part); a mail failure must not fail the webhook.
    // Park the email in the outbox so the 5-minute retry job still reaches the owner.
    logErr(`[stripe] failed to notify owner of ${accountId} (${kind}):`, err);
    await writeOutbox({
      tenantId: tenant.id,
      kind: "stripe_account_status",
      dedupeKey: `stripe-account-status:${tenant.id}:${kind}:${eventId}`,
      payload: JSON.parse(JSON.stringify(payload)),
      lastError: err instanceof Error ? err.message : String(err),
    });
  }
}

export interface AccountStatusEmailParams {
  to: string;
  ownerName: string | null;
  tenantName: string;
  url: string;
  kind: "restricted" | "deauthorized";
}

/** Owner e-mail for a restricted / disconnected Stripe account. Throws on send failure (the outbox retries). */
export async function sendAccountStatusEmail(p: AccountStatusEmailParams): Promise<void> {
  const what =
    p.kind === "deauthorized"
      ? "Your Stripe account was disconnected from AgroSphere."
      : "Stripe has restricted your connected account and needs more information from you.";
  await sendEmailOrThrow({
    to: p.to,
    subject: "Action needed: payments are paused on your AgroSphere store",
    html:
      `<p>Hello ${escapeHtml(p.ownerName ?? "there")},</p>` +
      `<p>${what} Until this is resolved, customers cannot check out on <strong>${escapeHtml(p.tenantName)}</strong>. ` +
      `Payments resume as soon as Stripe has what it needs and re-enables your account.</p>` +
      `<p>Review your account here: <a href="${escapeHtml(p.url)}">${escapeHtml(p.url)}</a></p>`,
  });
}
