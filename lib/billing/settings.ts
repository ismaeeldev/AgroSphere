import type { PlanTier } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Module 13.1 - grace-period setting and Plan list prices (integer minor units).
export const DEFAULT_GRACE_DAYS = 7;
export const MIN_GRACE_DAYS = 1;
export const MAX_GRACE_DAYS = 90;
export const MIN_PRICE_MINOR = 100; // $1.00
export const MAX_PRICE_MINOR = 1_000_000; // $10,000.00

export interface BillingActor {
  id: string | null;
  name: string;
}

export async function getGracePeriodDays(): Promise<number> {
  const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" }, select: { billingGracePeriodDays: true } });
  return row?.billingGracePeriodDays ?? DEFAULT_GRACE_DAYS;
}

export interface GraceImpact {
  midGrace: number;
  /** Tenants that would be suspended on the next run if the grace period were `days`. */
  wouldSuspend: number;
}

/**
 * DECISION (spec Pass II item 8): the grace period is evaluated at suspension time against the CURRENT setting, so a change applies
 * to tenants already mid-grace (tightening can suspend them on the next hourly run). This is deliberate: the settings UI shows the
 * mid-grace count precisely so the owner sees who a tighter number affects.
 */
export async function getGraceImpact(days: number, now: Date = new Date()): Promise<GraceImpact> {
  return withPlatformContext(async (tx) => {
    const rows = await tx.$queryRaw<{ mid: number; would: number }[]>`
      SELECT count(DISTINCT t."id")::int AS mid,
             count(DISTINCT t."id") FILTER (WHERE i."firstPaymentFailedAt" + make_interval(days => ${days}::int) <= ${now}::timestamp)::int AS would
      FROM "PlatformInvoice" i JOIN "Tenant" t ON t."id" = i."tenantId"
      WHERE i."status" = 'open' AND i."firstPaymentFailedAt" IS NOT NULL AND t."status" = 'active'`;
    return { midGrace: rows[0]?.mid ?? 0, wouldSuspend: rows[0]?.would ?? 0 };
  });
}

export async function setGracePeriodDays(days: number, actor: BillingActor): Promise<{ before: number; after: number }> {
  if (!Number.isInteger(days) || days < MIN_GRACE_DAYS || days > MAX_GRACE_DAYS) throw new RangeError("grace_period_out_of_range");
  return withPlatformContext(async (tx) => {
    const cur = await tx.platformSettings.upsert({ where: { id: "singleton" }, create: { id: "singleton", billingGracePeriodDays: DEFAULT_GRACE_DAYS }, update: {} });
    await tx.platformSettings.update({ where: { id: "singleton" }, data: { billingGracePeriodDays: days } });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.BILLING_GRACE_PERIOD_EDITED,
        targetType: "PlatformSettings",
        targetId: "singleton",
        metadata: { before: cur.billingGracePeriodDays, after: days },
      },
    });
    return { before: cur.billingGracePeriodDays, after: days };
  });
}

export interface PlanPrice {
  tier: PlanTier;
  listPriceMinor: number;
}

export async function getPlanPrices(): Promise<PlanPrice[]> {
  const rows = await prisma.plan.findMany({ select: { tier: true, listPrice: true } });
  const order = { startup: 0, standard: 1, business: 2 } as const;
  return rows.map((r) => ({ tier: r.tier, listPriceMinor: Math.round(Number(r.listPrice) * 100) })).sort((a, b) => order[a.tier] - order[b.tier]);
}

/** Tenants of `tier` whose 12-month lock is open and whose locked price differs from `newMinor` (they keep the old price). */
export async function countGrandfathered(tier: PlanTier, newMinor: number, now: Date = new Date()): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "Tenant" t
    WHERE t."plan" = ${tier}::"PlanTier" AND t."status" IN ('active','suspended') AND t."deletedAt" IS NULL AND t."isDemo" = false
      AND t."customPriceOverride" IS NULL AND t."priceLockedAt" IS NOT NULL AND t."lockedPriceMinor" IS NOT NULL
      AND t."lockedPriceMinor" <> ${newMinor}::int AND t."priceLockedAt" + interval '12 months' > ${now}::timestamp`;
  return rows[0]?.n ?? 0;
}

export type SetPriceResult = { ok: true; before: number; after: number; grandfathered: number } | { ok: false; code: "invalid" | "conflict" | "not_found" };

/** Edits Plan.listPrice. `expectedBeforeMinor` is the price the editor saw (optimistic concurrency). */
export async function setPlanListPrice(tier: PlanTier, newMinor: number, expectedBeforeMinor: number, actor: BillingActor): Promise<SetPriceResult> {
  if (!Number.isInteger(newMinor) || newMinor < MIN_PRICE_MINOR || newMinor > MAX_PRICE_MINOR) return { ok: false, code: "invalid" };
  const res = await withPlatformContext(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; minor: number }[]>(
      Prisma.sql`SELECT "id", round("listPrice" * 100)::int AS minor FROM "Plan" WHERE "tier" = ${tier}::"PlanTier" FOR UPDATE`
    );
    const cur = rows[0];
    if (!cur) return { code: "not_found" as const };
    if (cur.minor !== expectedBeforeMinor) return { code: "conflict" as const };
    if (cur.minor === newMinor) return { code: "invalid" as const };
    await tx.plan.update({ where: { id: cur.id }, data: { listPrice: new Prisma.Decimal(newMinor).div(100) } });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.PLAN_PRICE_EDITED,
        targetType: "Plan",
        targetId: cur.id,
        metadata: { tier, beforeMinor: cur.minor, afterMinor: newMinor },
      },
    });
    return { before: cur.minor };
  });
  if ("code" in res && res.code) return { ok: false, code: res.code };
  if (!("before" in res) || res.before === undefined) return { ok: false, code: "not_found" };
  const grandfathered = await countGrandfathered(tier, newMinor);
  return { ok: true, before: res.before, after: newMinor, grandfathered };
}
