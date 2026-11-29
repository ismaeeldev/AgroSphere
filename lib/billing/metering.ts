import type { PlanTier } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { daysUntilReset, usagePeriod, type UsagePeriod } from "./period";
import { getFeatureFlag } from "./feature-flags";
import { feeBearingPredicate } from "@/lib/finance/queries";

// Module 13.1 - per-tenant usage counters (SRS 2.3.2). Every figure is one bounded SQL aggregate (no row loops), read inside
// withTenantContext(tenantId): the standard RLS-scoped client, never BYPASSRLS.
//
// Stripe-fee pass-through = sum of Order.applicationFeeAmount (Stripe's processing fee collected at cost; NOT AgroSphere revenue - no take rate) (Decimal major units -> integer minor units per row, so the total is
// an exact integer) over every CAPTURED payment (A-012: the SAME feeBearingPredicate as the tenant's Finance page - incl. oversold, refunded, disputed and
// paid-then-cancelled orders, because Stripe keeps its processing fee on a refund and the company bears it; pending / failed / never-paid orders carry none). Demo tenants accrue nothing (PROJECT-STATE 15.4 isDemo rule applies to
// every GMV site: lifetime, current-period, and the invoice-reconciliation figure all come from this one function).

export interface TenantUsage {
  tenantId: string;
  plan: PlanTier;
  isDemo: boolean;
  period: UsagePeriod;
  resetsInDays: number;
  anniversaryIso: string;
  aiChatMessages: { used: number; cap: number | null };
  diagnoses: { used: number; cap: number | null };
  staffSeats: { used: number; cap: number | null };
  products: number;
  storage: { usedBytes: number; capBytes: number | null };
  /** Stripe processing fees passed through at cost. Informational only: this is NOT platform revenue. */
  stripeFees: { lifetimeMinor: number; periodMinor: number };
}

export async function getTenantUsage(tenantId: string, now: Date = new Date()): Promise<TenantUsage | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true, isDemo: true, billingAnniversary: true, priceLockedAt: true, createdAt: true, staffSeatsUsed: true, staffSeatCap: true, storageUsedBytes: true },
  });
  if (!tenant) return null;
  const anchor = tenant.billingAnniversary ?? tenant.priceLockedAt ?? tenant.createdAt;
  const period = usagePeriod(anchor, now);

  const agg = await withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<
      { chat: number; diag: number; products: number; fee_life: bigint; fee_period: bigint }[]
    >`
      SELECT
        (SELECT count(*)::int FROM "ChatMessage" m JOIN "ChatSession" s ON s."id" = m."chatSessionId"
          WHERE s."tenantId" = ${tenantId} AND m."role" = 'user'
            AND m."createdAt" >= ${period.start}::timestamp AND m."createdAt" < ${period.end}::timestamp) AS chat,
        (SELECT count(*)::int FROM "DiagnosisRequest" d
          WHERE d."tenantId" = ${tenantId} AND d."createdAt" >= ${period.start}::timestamp AND d."createdAt" < ${period.end}::timestamp) AS diag,
        (SELECT count(*)::int FROM "Product" p WHERE p."tenantId" = ${tenantId} AND p."archivedAt" IS NULL) AS products,
        (SELECT COALESCE(sum(round(o."applicationFeeAmount" * 100)), 0)::bigint FROM "Order" o
          WHERE o."tenantId" = ${tenantId} AND o."stripePaymentIntentId" IS NOT NULL AND ${feeBearingPredicate}) AS fee_life,
        (SELECT COALESCE(sum(round(o."applicationFeeAmount" * 100)), 0)::bigint FROM "Order" o
          WHERE o."tenantId" = ${tenantId} AND o."stripePaymentIntentId" IS NOT NULL AND ${feeBearingPredicate}
            AND o."createdAt" >= ${period.start}::timestamp AND o."createdAt" < ${period.end}::timestamp) AS fee_period`;
    return rows[0];
  });

  const [chatFlag, diagFlag, storageFlag] = await Promise.all([
    getFeatureFlag(tenant.plan, "ai-chat-messages"),
    getFeatureFlag(tenant.plan, "ai-diagnoses"),
    getFeatureFlag(tenant.plan, "storage-gb"),
  ]);
  const zeroIfDemo = (n: bigint | number) => (tenant.isDemo ? 0 : Number(n));
  return {
    tenantId,
    plan: tenant.plan,
    isDemo: tenant.isDemo,
    period,
    resetsInDays: daysUntilReset(period, now),
    anniversaryIso: anchor.toISOString(),
    aiChatMessages: { used: agg.chat, cap: chatFlag?.numericLimit ?? null },
    diagnoses: { used: agg.diag, cap: diagFlag?.numericLimit ?? null },
    staffSeats: { used: tenant.staffSeatsUsed, cap: tenant.staffSeatCap },
    products: agg.products,
    storage: { usedBytes: Number(tenant.storageUsedBytes), capBytes: storageFlag?.numericLimit != null ? storageFlag.numericLimit * 1024 ** 3 : null },
    stripeFees: { lifetimeMinor: zeroIfDemo(agg.fee_life), periodMinor: zeroIfDemo(agg.fee_period) },
  };
}
