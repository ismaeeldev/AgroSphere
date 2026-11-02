import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { evaluateAccount } from "../account-status";
import { getStripe } from "../client";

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
    await prisma.tenant.updateMany({
      where: { stripeConnectAccountId: accountId },
      data: { stripeDetailsSubmitted: Boolean(account.details_submitted) },
    });
    if (health.restricted) {
      await markRestricted(accountId, "restricted");
    } else if (health.complete) {
      // RECOVERY (or first completion): capabilities active + no disabled_reason + details submitted.
      await prisma.tenant.updateMany({
        where: { stripeConnectAccountId: accountId, stripeOnboardingComplete: false },
        data: { stripeOnboardingComplete: true },
      });
    }
    // else: mid-onboarding (nothing restricted, details not yet submitted) — no state change.
    return;
  }

  if (event.type === "account.application.deauthorized") {
    const accountId = event.account;
    if (!accountId) return;
    await markRestricted(accountId, "deauthorized");
  }
}

async function markRestricted(accountId: string, kind: "restricted" | "deauthorized"): Promise<void> {
  // Conditional flip: only a tenant that is CURRENTLY complete transitions (count === 1). That
  // makes the owner notification fire once per genuine true->false transition — repeated/related
  // events find the field already false and send nothing, and a tenant still mid-onboarding (never
  // complete) is never emailed a "needs attention" message. (Cross-event dedup proper is 8.3's.)
  const { count } = await prisma.tenant.updateMany({
    where: { stripeConnectAccountId: accountId, stripeOnboardingComplete: true },
    data: { stripeOnboardingComplete: false },
  });
  if (count === 0) return;

  const tenant = await prisma.tenant.findFirst({
    where: { stripeConnectAccountId: accountId },
    select: { name: true, subdomain: true, ownerEmail: true, ownerName: true },
  });
  if (!tenant?.ownerEmail) {
    console.error(`[stripe] ${kind} for ${accountId}: tenant has no ownerEmail — owner not notified.`);
    return;
  }
  const url = `https://${tenant.subdomain}.${ROOT_DOMAIN}/dashboard/billing`;
  const what =
    kind === "deauthorized"
      ? "Your Stripe account was disconnected from AgroSphere."
      : "Stripe has restricted your connected account and needs more information from you.";
  try {
    await sendEmailOrThrow({
      to: tenant.ownerEmail,
      subject: "Action needed: payments are paused on your AgroSphere store",
      html:
        `<p>Hello ${escapeHtml(tenant.ownerName ?? "there")},</p>` +
        `<p>${what} Until this is resolved, customers cannot check out on <strong>${escapeHtml(tenant.name)}</strong>.</p>` +
        `<p>Review your account here: <a href="${url}">${url}</a></p>`,
    });
  } catch (err) {
    // State is already flipped (the safety-critical part); a mail failure must not fail the webhook.
    console.error(`[stripe] failed to notify owner of ${accountId} (${kind}):`, err);
  }
}
