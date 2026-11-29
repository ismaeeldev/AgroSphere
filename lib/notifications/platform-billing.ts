import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { rootDomain, schemeFor } from "@/lib/tenant-host";

/** F-3906: the owner's Billing page on the store's own host (same URL form as the other owner e-mails). */
export function billingPageUrl(subdomain: string): string {
  const root = rootDomain();
  return `${schemeFor(root)}://${subdomain}.${root}/dashboard/billing`;
}

// Module 13.1 - tenant-facing platform-billing emails. All interpolated values are escaped; amounts are formatted from integer minor units.
const fmt = (minor: number, currency = "usd") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(minor / 100);

export interface DunningReminderParams {
  to: string;
  tenantName: string;
  amountDueMinor: number;
  currency: string;
  graceDaysLeft: number;
  /** The store is ALREADY suspended for billing (an earlier invoice outlived its grace): never promise it stays online. */
  suspended?: boolean;
  /** F-3906: the Billing page link (billingPageUrl). */
  billingUrl?: string;
}

/** Pure builder (exported for tests). */
export function dunningReminderEmail(p: DunningReminderParams): { to: string; subject: string; html: string } {
  const standing = p.suspended
    ? `<p>Your store is currently suspended for non-payment. It reactivates automatically as soon as payment succeeds.</p>`
    : `<p>Your store stays online for ${Math.max(0, p.graceDaysLeft)} more day(s); after that it will be suspended until payment succeeds.</p>`;
  return {
    to: p.to,
    subject: `Action needed: your AgroSphere payment of ${fmt(p.amountDueMinor, p.currency)} failed`,
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>We could not collect your AgroSphere subscription payment of <strong>${fmt(p.amountDueMinor, p.currency)}</strong>. Please update your payment method in the billing page.</p>${standing}${p.billingUrl ? `<p><a href="${escapeHtml(p.billingUrl)}">Open your billing page</a></p>` : ""}`,
  };
}

export async function sendDunningReminder(p: DunningReminderParams): Promise<void> {
  await sendEmailOrThrow(dunningReminderEmail(p));
}

export async function sendSuspensionNotice(p: { to: string; tenantName: string }): Promise<void> {
  await sendEmailOrThrow({
    to: p.to,
    subject: "Your AgroSphere store has been suspended for non-payment",
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>Your store was suspended because the subscription payment is overdue. It reactivates automatically as soon as payment succeeds.</p>`,
  });
}

/** F-611: a price DECREASE reaches locked tenants too (effective price is min(locked, list)); an increase never touches them before the lock ends. */
export function priceChangeNoticeHtml(p: { tenantName: string; tierName: string; oldMinor: number; newMinor: number; lockEndsOn: string }): string {
  const body =
    p.newMinor < p.oldMinor
      ? `The ${escapeHtml(p.tierName)} plan price is dropping to <strong>${fmt(p.newMinor)}</strong>/month. Your price drops too: from your next invoice you pay <strong>${fmt(p.newMinor)}</strong>/month instead of ${fmt(p.oldMinor)}/month.`
      : `The ${escapeHtml(p.tierName)} plan price is changing to <strong>${fmt(p.newMinor)}</strong>/month for new customers. Your price stays at <strong>${fmt(p.oldMinor)}</strong>/month until ${escapeHtml(p.lockEndsOn)}.`;
  return `<p>Hello ${escapeHtml(p.tenantName)},</p><p>${body}</p>`;
}

export async function sendPriceChangeNotice(p: {
  to: string;
  tenantName: string;
  tierName: string;
  oldMinor: number;
  newMinor: number;
  lockEndsOn: string;
  idempotencyKey?: string;
}): Promise<void> {
  await sendEmailOrThrow({
    idempotencyKey: p.idempotencyKey,
    to: p.to,
    subject: `AgroSphere ${p.tierName} pricing update`,
        html: priceChangeNoticeHtml(p),
  });
}

export async function sendRelockNotice(p: {
  to: string;
  tenantName: string;
  oldMinor: number;
  newMinor: number;
}): Promise<void> {
  await sendEmailOrThrow({
    to: p.to,
    subject: "Your AgroSphere plan price has been updated",
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>Your 12-month price guarantee has ended. From your next invoice your plan is ${fmt(p.newMinor)}/month (previously ${fmt(p.oldMinor)}/month).</p>`,
  });
}

// DEC-1: trial reminder (T-3 days) and trial-expiry suspension notice.
export function trialReminderEmail(p: { to: string; tenantName: string; daysLeft: number; kind?: "before_end" | "trial_ended" | "last_grace_day" }): { to: string; subject: string; html: string } {
  if (p.kind === "trial_ended") {
    return { to: p.to, subject: "Your AgroSphere trial has ended: grace period started", html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>Your free trial has ended. Your store stays online during a short grace period. Start your monthly plan from the Billing page now; if no plan is started when the grace period ends, the store is suspended and your customers see an unavailable page.</p>` };
  }
  if (p.kind === "last_grace_day") {
    return { to: p.to, subject: "Last day: your AgroSphere store will be suspended tomorrow", html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>This is the last day of your grace period. Start your monthly plan from the Billing page today to keep your store online; otherwise it will be suspended.</p>` };
  }
  return {
    to: p.to,
    subject: `Your AgroSphere trial ends in ${p.daysLeft} day(s)`,
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>Your free trial ends in ${p.daysLeft} day(s). Start your monthly plan from the Billing page to keep your store online; a short grace period follows the trial before the store is suspended.</p>`,
  };
}
export async function sendTrialReminder(p: { to: string; tenantName: string; daysLeft: number; kind?: "before_end" | "trial_ended" | "last_grace_day" }): Promise<void> {
  await sendEmailOrThrow(trialReminderEmail(p));
}
export async function sendTrialSuspensionNotice(p: { to: string; tenantName: string }): Promise<void> {
  await sendEmailOrThrow({
    to: p.to,
    subject: "Your AgroSphere store has been suspended: trial ended",
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>Your trial and grace period ended without a subscription, so the store was suspended. Start your monthly plan from the Billing page and it reactivates as soon as payment succeeds.</p>`,
  });
}

// F-3905: the platform subscription ended (cancelled by the owner at period end, cancelled in Stripe, or dunning ran out). The store is suspended;
// the owner is told why and where to restart billing.
export interface SubscriptionEndedParams {
  to: string;
  tenantName: string;
  billingUrl: string;
  cancelledByOwner: boolean;
}

export function subscriptionEndedEmail(p: SubscriptionEndedParams): { subject: string; html: string } {
  const why = p.cancelledByOwner ? "The subscription ended after you cancelled it." : "The subscription ended, so the store was suspended.";
  return {
    subject: "Your AgroSphere subscription has ended and your store is suspended",
    html: `<p>Hello ${escapeHtml(p.tenantName)},</p><p>${why} Your customers now see an unavailable page until a plan is active again.</p><p>To restart, choose a plan on the billing page: <a href="${escapeHtml(p.billingUrl)}">${escapeHtml(p.billingUrl)}</a>. The store comes back as soon as the new subscription is paid.</p>`,
  };
}

export async function sendSubscriptionEndedNotice(p: SubscriptionEndedParams): Promise<void> {
  await sendEmailOrThrow({ to: p.to, ...subscriptionEndedEmail(p) });
}
