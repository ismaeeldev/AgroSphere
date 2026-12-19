import type Stripe from "stripe";
import { getTierLimits, overQuotaFor } from "@/lib/billing/tier-limits";
import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { enforceCustomPagesCapAfterPlanChange } from "@/lib/cms/custom-pages";
import { errSummary } from "@/lib/stripe/err-summary";
import { effectivePrice, planChangeRule } from "./pricing";
import { updateSubscriptionPrice } from "./stripe-subscription";

// SD-102: tenant-owner self-service plan change / cancel on the PLATFORM Stripe subscription.
//  - upgrade: price moves now with proration (Stripe create_prorations), plan flips in the DB immediately (only after Stripe accepted it);
//  - downgrade: allowed only when seats/storage fit the new plan unless acknowledgeOverQuota (A-004); the Stripe price drops for the NEXT
//    invoice (no proration) and Tenant.pendingPlan records the switch, which takes effect at the period end (webhook rollover / sweep);
//  - cancel: cancel_at_period_end on the subscription (reversible until the period ends); the subscription.deleted webhook then suspends.
// Every state change writes a tenant-visible audit row. Callers enforce tenant_owner + MFA + not-impersonating.

export type StripeSubApi = Pick<Stripe, "subscriptions" | "products">;
// F-610: limits come from the live feature matrix through lib/billing/tier-limits.ts (no second copy here).
export async function overQuota(plan: PlanTier, staffSeatsUsed: number, storageUsedBytes: number | bigint): Promise<string[]> {
  return overQuotaFor(await getTierLimits(plan), staffSeatsUsed, storageUsedBytes);
}

export type PlanChangeResult =
  | { ok: true; kind: "upgraded" | "downgrade_scheduled" | "downgrade_cancelled" | "noop"; effectiveAt?: string }
  | { ok: false; error: "no_subscription" | "not_active" | "downgrade_over_quota" | "stripe_error" | "not_found"; over?: string[] };

type Actor = { id: string; name: string };

async function audit(tenantId: string, actor: Actor, action: string, metadata: Record<string, string | number | boolean | null>) {
  await withTenantContext(tenantId, (tx) =>
    tx.auditLog.create({ data: { actorUserId: actor.id === "system" ? null : actor.id, actorNameSnapshot: actor.name, tenantId, action, targetType: "Tenant", targetId: tenantId, metadata } })
  ).catch((e) => console.warn("[billing-self-service] audit failed:", action, e instanceof Error ? e.name : "error"));
}

async function priceFor(customPriceOverride: unknown, plan: PlanTier): Promise<number | null> {
  const p = await prisma.plan.findUnique({ where: { tier: plan }, select: { listPrice: true } });
  if (!p) return null;
  const custom = customPriceOverride === null || customPriceOverride === undefined ? null : Number(String(customPriceOverride));
  // A grandfathered lock belongs to the plan it was locked on: a plan change prices at the target plan's CURRENT list price.
  return effectivePrice({ plan, priceLockedAt: null, lockedPriceMinor: null, customPriceOverrideMajor: custom }, Math.round(Number(p.listPrice) * 100), new Date()).amountMinor;
}

/** Stripe API versions differ on where the period end lives (subscription vs item). */
export function periodEndOf(sub: unknown): Date | null {
  const s = sub as { current_period_end?: number; items?: { data?: { current_period_end?: number }[] } };
  const n = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;
  return typeof n === "number" ? new Date(n * 1000) : null;
}

export async function requestPlanChange(
  tenantId: string,
  target: PlanTier,
  opts: { acknowledgeOverQuota?: boolean; actor: Actor; stripe?: StripeSubApi }
): Promise<PlanChangeResult> {
  const stripe = (opts.stripe ?? getStripe()) as never;
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true, status: true, stripeSubscriptionId: true, pendingPlan: true, customPriceOverride: true, staffSeatsUsed: true, storageUsedBytes: true, currentPeriodEnd: true, isDemo: true },
  });
  if (!t || t.isDemo) return { ok: false, error: "not_found" };
  if (t.status !== "active") return { ok: false, error: "not_active" };
  if (!t.stripeSubscriptionId) return { ok: false, error: "no_subscription" };

  // Choosing the current plan while a downgrade is pending withdraws that downgrade.
  if (target === t.plan) {
    if (!t.pendingPlan) return { ok: true, kind: "noop" };
    const cents = await priceFor(t.customPriceOverride, t.plan);
    if (cents === null) return { ok: false, error: "stripe_error" };
    try {
      await updateSubscriptionPrice(stripe, t.stripeSubscriptionId, cents, t.plan, "upgrade");
    } catch (e) {
      console.error("[plan-change] revert failed:", errSummary(e));
      return { ok: false, error: "stripe_error" };
    }
    await prisma.tenant.update({ where: { id: tenantId }, data: { pendingPlan: null, pendingPlanAcknowledgedOverQuota: false } });
    await audit(tenantId, opts.actor, AUDIT_ACTIONS.PLAN_DOWNGRADE_CANCELLED, { from: t.plan, wasPending: t.pendingPlan });
    return { ok: true, kind: "downgrade_cancelled" };
  }

  const rule = planChangeRule(t.plan, target);
  const cents = await priceFor(t.customPriceOverride, target);
  if (cents === null) return { ok: false, error: "stripe_error" };

  if (rule.timing === "immediate") {
    try {
      await updateSubscriptionPrice(stripe, t.stripeSubscriptionId, cents, target, "upgrade");
    } catch (e) {
      console.error("[plan-change] upgrade stripe update failed:", errSummary(e));
      return { ok: false, error: "stripe_error" };
    }
    await withPlatformContext((tx) => tx.tenant.update({ where: { id: tenantId }, data: { plan: target, pendingPlan: null, pendingPlanAcknowledgedOverQuota: false } }));
    await audit(tenantId, opts.actor, AUDIT_ACTIONS.PLAN_UPGRADED_SELF_SERVICE, { from: t.plan, to: target, priceMinor: cents, proration: "create_prorations" });
    await invalidate(tenantId);
    return { ok: true, kind: "upgraded" };
  }

  // Downgrade.
  const over = await overQuota(target, t.staffSeatsUsed, t.storageUsedBytes);
  if (over.length > 0 && opts.acknowledgeOverQuota !== true) return { ok: false, error: "downgrade_over_quota", over };
  try {
    await updateSubscriptionPrice(stripe, t.stripeSubscriptionId, cents, target, "relock");
  } catch (e) {
    console.error("[plan-change] downgrade stripe update failed:", errSummary(e));
    return { ok: false, error: "stripe_error" };
  }
  await prisma.tenant.update({ where: { id: tenantId }, data: { pendingPlan: target, pendingPlanAcknowledgedOverQuota: over.length > 0 } });
  await audit(tenantId, opts.actor, AUDIT_ACTIONS.PLAN_DOWNGRADE_SCHEDULED, { from: t.plan, to: target, overQuotaAcknowledged: over.length > 0, effectiveAt: t.currentPeriodEnd ? t.currentPeriodEnd.toISOString() : null });
  return { ok: true, kind: "downgrade_scheduled", effectiveAt: t.currentPeriodEnd?.toISOString() };
}

export async function setCancelAtPeriodEnd(
  tenantId: string,
  cancel: boolean,
  opts: { actor: Actor; stripe?: StripeSubApi }
): Promise<{ ok: true; cancelAtPeriodEnd: boolean; periodEnd: string | null } | { ok: false; error: "no_subscription" | "not_active" | "stripe_error" | "not_found" }> {
  const stripe = opts.stripe ?? getStripe();
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, stripeSubscriptionId: true, cancelAtPeriodEnd: true, isDemo: true } });
  if (!t || t.isDemo) return { ok: false, error: "not_found" };
  if (t.status !== "active") return { ok: false, error: "not_active" };
  if (!t.stripeSubscriptionId) return { ok: false, error: "no_subscription" };
  let sub: Stripe.Subscription;
  try {
    sub = await stripe.subscriptions.update(t.stripeSubscriptionId, { cancel_at_period_end: cancel });
  } catch (e) {
    console.error("[cancel] stripe update failed:", errSummary(e));
    return { ok: false, error: "stripe_error" };
  }
  const end = periodEndOf(sub);
  if (t.cancelAtPeriodEnd !== cancel) {
    await prisma.tenant.update({ where: { id: tenantId }, data: { cancelAtPeriodEnd: cancel, ...(end ? { currentPeriodEnd: end } : {}) } });
    await audit(tenantId, opts.actor, cancel ? AUDIT_ACTIONS.SUBSCRIPTION_CANCEL_SCHEDULED : AUDIT_ACTIONS.SUBSCRIPTION_CANCEL_RESUMED, { periodEnd: end ? end.toISOString() : null });
  }
  return { ok: true, cancelAtPeriodEnd: cancel, periodEnd: end ? end.toISOString() : null };
}

/** Applies a scheduled downgrade (DB plan flips). Idempotent: only acts while pendingPlan is set. Returns true if applied. */
export async function applyPendingPlanChange(tenantId: string): Promise<boolean> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, pendingPlan: true } });
  if (!t?.pendingPlan) return false;
  if (t.pendingPlan === t.plan) {
    await prisma.tenant.update({ where: { id: tenantId }, data: { pendingPlan: null } });
    return false;
  }
  const to = t.pendingPlan;
  const n = await withPlatformContext((tx) => tx.tenant.updateMany({ where: { id: tenantId, pendingPlan: to }, data: { plan: to, pendingPlan: null, pendingPlanAcknowledgedOverQuota: false } }));
  if (n.count !== 1) return false;
  await audit(tenantId, { id: "system", name: "system:subscription-period-end" }, AUDIT_ACTIONS.PLAN_DOWNGRADE_APPLIED, { from: t.plan, to });
  await invalidate(tenantId);
  await enforceCustomPagesCapAfterPlanChange(tenantId, { id: null, name: "system:subscription-period-end" }); // 17.13: unpublish excess custom pages
  return true;
}

/** Daily safety net for tenants whose scheduled downgrade period has ended (webhook rollover normally applies it first). */
export async function applyDuePendingPlanChanges(now: Date = new Date()): Promise<number> {
  const due = await prisma.tenant.findMany({ where: { pendingPlan: { not: null }, currentPeriodEnd: { lte: now } }, select: { id: true }, take: 500 });
  let n = 0;
  for (const d of due) if (await applyPendingPlanChange(d.id)) n++;
  return n;
}

async function invalidate(tenantId: string) {
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
    if (t) await (await import("@/lib/tenant-cache")).invalidateTenantCache(t.subdomain);
  } catch {
    /* best effort */
  }
}
