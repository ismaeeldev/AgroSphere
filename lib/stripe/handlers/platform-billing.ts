import { logErr, payLog } from "@/lib/payments/log-err";
import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { reactivateTenant } from "@/lib/tenant-lifecycle";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { effectivePrice } from "@/lib/billing/pricing";
import { getGracePeriodDays } from "@/lib/billing/settings";
import { billingPageUrl, sendDunningReminder } from "@/lib/notifications/platform-billing";

// Module 13.1 (SRS 2.3.3). Platform-account subscription invoices, registered on Module 8.3's shared webhook registry
// (lib/stripe/webhook-router.ts). Platform events carry NO `account` field; any event WITH one is a Connect-account event and is
// ignored here (tenant order payments never touch platform billing).
//
// Idempotency model (the 8.3 StripeWebhookEvent table dedups event ids; Inngest may still run a handler twice after a crash):
//  - every write is a monotonic upsert keyed by stripeInvoiceId (GREATEST / LEAST / COALESCE), never an increment;
//  - `paid` is terminal: a payment_failed that arrives AFTER (or is replayed after) payment_succeeded is ignored;
//  - the dunning reminder is claimed with a conditional UPDATE on the event's UTC day, so one reminder per invoice per day;
//  - reactivation is one atomic conditional UPDATE (status=suspended AND reason=billing), so a double delivery cannot double-log.

type InvoiceLike = {
  id: string;
  customer?: string | { id: string } | null;
  amount_due?: number;
  amount_paid?: number;
  currency?: string;
  attempt_count?: number;
  period_start?: number;
  period_end?: number;
  billing_reason?: string | null;
  subscription_details?: { metadata?: Record<string, string> | null } | null;
  parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null;
  metadata?: Record<string, string> | null;
};

export interface PlatformBillingDeps {
  sendDunning: typeof sendDunningReminder;
  reactivate: typeof reactivateTenant;
  invalidateCache: (subdomain: string) => Promise<void>;
  graceDays: () => Promise<number>;
  now: () => Date;
}

const defaultDeps: PlatformBillingDeps = {
  sendDunning: sendDunningReminder,
  reactivate: reactivateTenant,
  invalidateCache: invalidateTenantCache,
  graceDays: getGracePeriodDays,
  now: () => new Date(),
};

const utcDay = (d: Date) => d.toISOString().slice(0, 10);
const fromUnix = (s: number | undefined) => (typeof s === "number" ? new Date(s * 1000) : null);

interface TenantRow {
  id: string;
  name: string;
  subdomain: string;
  ownerEmail: string | null;
  plan: "startup" | "standard" | "business";
  status: string;
  suspensionReason: string | null;
  priceLockedAt: Date | null;
  lockedPriceMinor: number | null;
  customPriceOverride: Prisma.Decimal | null;
}

async function resolveTenant(tx: Prisma.TransactionClient, invoice: InvoiceLike): Promise<TenantRow | null> {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  if (customerId) {
    const t = await tx.tenant.findUnique({ where: { stripeCustomerId: customerId } });
    if (t) return t;
  }
  const metaId = invoice.subscription_details?.metadata?.tenantId ?? invoice.parent?.subscription_details?.metadata?.tenantId ?? invoice.metadata?.tenantId;
  if (metaId) return tx.tenant.findUnique({ where: { id: metaId } });
  return null;
}

async function expectedAmount(tx: Prisma.TransactionClient, t: TenantRow, now: Date): Promise<number | null> {
  const plan = await tx.plan.findUnique({ where: { tier: t.plan }, select: { listPrice: true } });
  if (!plan) return null;
  return effectivePrice(
    { plan: t.plan, priceLockedAt: t.priceLockedAt, lockedPriceMinor: t.lockedPriceMinor, customPriceOverrideMajor: t.customPriceOverride === null ? null : Number(t.customPriceOverride) },
    Math.round(Number(plan.listPrice) * 100),
    now
  ).amountMinor;
}

export async function handleInvoicePaymentFailed(event: Stripe.Event, deps: PlatformBillingDeps = defaultDeps): Promise<void> {
  if ((event as { account?: string | null }).account) return; // Connect-account event: not platform billing
  const invoice = event.data.object as unknown as InvoiceLike;
  const eventAt = new Date(event.created * 1000);
  const day = utcDay(eventAt);
  const now = deps.now();

  const claim = await withPlatformContext(async (tx) => {
    const tenant = await resolveTenant(tx, invoice);
    if (!tenant) {
      payLog.warn(`[platform-billing] ${event.id}: no tenant for invoice ${invoice.id}; ignoring.`);
      return null;
    }
    const expected = await expectedAmount(tx, tenant, now);
    const attempts = Math.max(1, invoice.attempt_count ?? 1);
    const periodStart = fromUnix(invoice.period_start);
    const periodEnd = fromUnix(invoice.period_end);
    // Monotonic upsert. status stays 'paid' once paid; the grace anchor is the EARLIEST failure ever seen (LEAST), so neither a retry
    // nor an out-of-order earlier event can move it forward, and a replay is a no-op.
    const rows = await tx.$queryRaw<{ id: string; status: string; firstPaymentFailedAt: Date; lastDunningReminderOn: string | null }[]>`
      INSERT INTO "PlatformInvoice" ("id","tenantId","stripeInvoiceId","status","amountDueMinor","amountPaidMinor","expectedAmountMinor","currency",
        "periodStart","periodEnd","firstPaymentFailedAt","failedAttempts","lastEventAt","updatedAt")
      VALUES (${"pi_" + invoice.id}, ${tenant.id}, ${invoice.id}, 'open', ${invoice.amount_due ?? 0}, 0, ${expected}, ${invoice.currency ?? "usd"},
        ${periodStart}::timestamp, ${periodEnd}::timestamp, ${eventAt}::timestamp, ${attempts}, ${eventAt}::timestamp, CURRENT_TIMESTAMP)
      ON CONFLICT ("stripeInvoiceId") DO UPDATE SET
        "firstPaymentFailedAt" = LEAST(COALESCE("PlatformInvoice"."firstPaymentFailedAt", EXCLUDED."firstPaymentFailedAt"), EXCLUDED."firstPaymentFailedAt"),
        "failedAttempts" = GREATEST("PlatformInvoice"."failedAttempts", EXCLUDED."failedAttempts"),
        "lastEventAt" = GREATEST("PlatformInvoice"."lastEventAt", EXCLUDED."lastEventAt"),
        "amountDueMinor" = CASE WHEN "PlatformInvoice"."status" = 'paid' THEN "PlatformInvoice"."amountDueMinor" ELSE EXCLUDED."amountDueMinor" END,
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING "id","status","firstPaymentFailedAt","lastDunningReminderOn"`;
    const row = rows[0];
    if (row.status === "paid") return null; // paid is terminal: late/replayed failure
    // One reminder per invoice per (event) day: conditional claim, atomic under concurrent delivery.
    const claimed = await tx.$executeRaw`
      UPDATE "PlatformInvoice" SET "lastDunningReminderOn" = ${day}
      WHERE "id" = ${row.id} AND "status" = 'open' AND "lastDunningReminderOn" IS DISTINCT FROM ${day}`;
    if (claimed !== 1) return null;
    return { tenant, invoiceRowId: row.id, previousDay: row.lastDunningReminderOn, firstFailedAt: row.firstPaymentFailedAt, amountDue: invoice.amount_due ?? 0, currency: invoice.currency ?? "usd" };
  });
  if (!claim || !claim.tenant.ownerEmail) return;

  try {
    const grace = await deps.graceDays();
    const deadline = claim.firstFailedAt.getTime() + grace * 86_400_000;
    await deps.sendDunning({
      to: claim.tenant.ownerEmail,
      tenantName: claim.tenant.name,
      amountDueMinor: claim.amountDue,
      currency: claim.currency,
      graceDaysLeft: Math.ceil((deadline - now.getTime()) / 86_400_000),
      // A-002: a store already suspended for billing is not "online for N more days".
      suspended: claim.tenant.status === "suspended" && claim.tenant.suspensionReason === "billing",
      billingUrl: billingPageUrl(claim.tenant.subdomain), // F-3906
    });
  } catch (err) {
    // Release the claim so the retry (Inngest) can send; rethrow to trigger that retry.
    await withPlatformContext((tx) =>
      tx.$executeRaw`UPDATE "PlatformInvoice" SET "lastDunningReminderOn" = ${claim.previousDay} WHERE "id" = ${claim.invoiceRowId} AND "lastDunningReminderOn" = ${day}`
    );
    throw err;
  }
}

export async function handleInvoicePaymentSucceeded(event: Stripe.Event, deps: PlatformBillingDeps = defaultDeps): Promise<void> {
  if ((event as { account?: string | null }).account) return;
  const invoice = event.data.object as unknown as InvoiceLike;
  const eventAt = new Date(event.created * 1000);
  const now = deps.now();

  const outcome = await withPlatformContext(async (tx) => {
    const tenant = await resolveTenant(tx, invoice);
    if (!tenant) {
      payLog.warn(`[platform-billing] ${event.id}: no tenant for invoice ${invoice.id}; ignoring.`);
      return null;
    }
    const expected = await expectedAmount(tx, tenant, now);
    await tx.$executeRaw`
      INSERT INTO "PlatformInvoice" ("id","tenantId","stripeInvoiceId","status","amountDueMinor","amountPaidMinor","expectedAmountMinor","currency",
        "periodStart","periodEnd","paidAt","failedAttempts","lastEventAt","updatedAt")
      VALUES (${"pi_" + invoice.id}, ${tenant.id}, ${invoice.id}, 'paid', ${invoice.amount_due ?? 0}, ${invoice.amount_paid ?? 0}, ${expected}, ${invoice.currency ?? "usd"},
        ${fromUnix(invoice.period_start)}::timestamp, ${fromUnix(invoice.period_end)}::timestamp, ${eventAt}::timestamp, 0, ${eventAt}::timestamp, CURRENT_TIMESTAMP)
      ON CONFLICT ("stripeInvoiceId") DO UPDATE SET
        "status" = 'paid',
        "amountPaidMinor" = GREATEST("PlatformInvoice"."amountPaidMinor", EXCLUDED."amountPaidMinor"),
        "paidAt" = COALESCE("PlatformInvoice"."paidAt", EXCLUDED."paidAt"),
        "lastEventAt" = GREATEST("PlatformInvoice"."lastEventAt", EXCLUDED."lastEventAt"),
        "updatedAt" = CURRENT_TIMESTAMP`;
    // Reactivate only when NO other unpaid failed invoice remains for this tenant.
    const stillOwed = await tx.platformInvoice.count({ where: { tenantId: tenant.id, status: "open", firstPaymentFailedAt: { not: null } } });
    return { tenant, stillOwed };
  });
  if (!outcome || outcome.stillOwed > 0) return;
  const t = outcome.tenant;
  // reactivateTenant itself enforces status=suspended AND suspensionReason=billing in ONE atomic UPDATE (a policy_violation / other
  // suspension is never lifted by a payment, and a duplicate delivery cannot double-reactivate or double-log).
  const reactivated = await deps.reactivate(t.id, "payment_recovery");
  if (reactivated) await deps.invalidateCache(t.subdomain).catch((e) => logErr("[platform-billing] tenant cache invalidation failed:", e));
}

// Voided / uncollectible / deleted invoices (13.1 deferred item). The invoice leaves 'open' so the grace-period suspension job (which only
// selects status='open') no longer counts it. Monotonic: 'paid' is terminal and never overwritten; replays are no-ops (the UPDATE only
// touches rows still 'open', or inserts the row). A voided invoice is a waiver, so if it was the last thing owed and the tenant was
// billing-suspended, it is reactivated (same atomic guarded path as a payment). 'uncollectible' is NOT forgiveness: no reactivation.
async function closeInvoice(event: Stripe.Event, newStatus: "void" | "uncollectible" | "deleted", deps: PlatformBillingDeps): Promise<void> {
  if ((event as { account?: string | null }).account) return;
  const invoice = event.data.object as unknown as InvoiceLike;
  const eventAt = new Date(event.created * 1000);
  const now = deps.now();
  const outcome = await withPlatformContext(async (tx) => {
    const tenant = await resolveTenant(tx, invoice);
    if (!tenant) {
      payLog.warn(`[platform-billing] ${event.id}: no tenant for invoice ${invoice.id}; ignoring.`);
      return null;
    }
    const expected = await expectedAmount(tx, tenant, now);
    await tx.$executeRaw`
      INSERT INTO "PlatformInvoice" ("id","tenantId","stripeInvoiceId","status","amountDueMinor","amountPaidMinor","expectedAmountMinor","currency",
        "periodStart","periodEnd","failedAttempts","lastEventAt","updatedAt")
      VALUES (${"pi_" + invoice.id}, ${tenant.id}, ${invoice.id}, ${newStatus}, ${invoice.amount_due ?? 0}, ${invoice.amount_paid ?? 0}, ${expected}, ${invoice.currency ?? "usd"},
        ${fromUnix(invoice.period_start)}::timestamp, ${fromUnix(invoice.period_end)}::timestamp, 0, ${eventAt}::timestamp, CURRENT_TIMESTAMP)
      ON CONFLICT ("stripeInvoiceId") DO UPDATE SET
        "status" = CASE WHEN "PlatformInvoice"."status" = 'open' THEN ${newStatus} ELSE "PlatformInvoice"."status" END,
        "lastEventAt" = GREATEST("PlatformInvoice"."lastEventAt", EXCLUDED."lastEventAt"),
        "updatedAt" = CURRENT_TIMESTAMP`;
    const stillOwed = await tx.platformInvoice.count({ where: { tenantId: tenant.id, status: "open", firstPaymentFailedAt: { not: null } } });
    return { tenant, stillOwed };
  });
  if (!outcome || newStatus === "uncollectible" || outcome.stillOwed > 0) return;
  const reactivated = await deps.reactivate(outcome.tenant.id, "payment_recovery");
  if (reactivated) await deps.invalidateCache(outcome.tenant.subdomain).catch((e) => logErr("[platform-billing] tenant cache invalidation failed:", e));
}

export const handleInvoiceVoided = (event: Stripe.Event, deps: PlatformBillingDeps = defaultDeps) => closeInvoice(event, "void", deps);
export const handleInvoiceUncollectible = (event: Stripe.Event, deps: PlatformBillingDeps = defaultDeps) => closeInvoice(event, "uncollectible", deps);
export const handleInvoiceDeleted = (event: Stripe.Event, deps: PlatformBillingDeps = defaultDeps) => closeInvoice(event, "deleted", deps);
