import { withPlatformContext } from "@/lib/auth-db";
import { getPlatformMRRByTier, type MrrTierRow } from "./platform-mrr";
import { getGracePeriodDays } from "./settings";
import { getMrrTrend, type MrrTrend } from "./mrr-trend";

// Module 13.1 - data for /super-admin/billing. Platform-context reads only (PlatformInvoice is platform-written, tenant-RLS'd).
export type DunningStage = "grace" | "final_notice" | "suspended";

export function dunningStage(daysOverdue: number, graceDays: number, tenantStatus: string): DunningStage {
  if (tenantStatus === "suspended") return "suspended";
  return graceDays - daysOverdue <= 2 ? "final_notice" : "grace";
}

export function daysOverdueFrom(firstFailedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - firstFailedAt.getTime()) / 86_400_000));
}

export interface OverdueRow {
  invoiceId: string;
  tenantId: string;
  tenantName: string;
  subdomain: string;
  amountDueMinor: number;
  daysOverdue: number;
  stage: DunningStage;
}

export interface BillingOverview {
  generatedAt: string;
  mrrMinor: number;
  tiers: MrrTierRow[];
  graceDays: number;
  overdue: OverdueRow[];
  /** Paid-invoice revenue, last 30 days vs the 30 before (absent when the trend query failed). */
  trend?: MrrTrend;
}

export async function getBillingOverview(now: Date = new Date()): Promise<BillingOverview> {
  const [tiers, graceDays, trend, rows] = await Promise.all([
    getPlatformMRRByTier(now),
    getGracePeriodDays(),
    getMrrTrend(now).catch(() => undefined), // a trend failure must not take down the whole overview
    withPlatformContext((tx) =>
      tx.$queryRaw<
        { id: string; tenantId: string; name: string; subdomain: string; amountDueMinor: number; firstPaymentFailedAt: Date; status: string }[]
      >`
        SELECT i."id", i."tenantId", t."name", t."subdomain", i."amountDueMinor", i."firstPaymentFailedAt", t."status"::text AS status
        FROM "PlatformInvoice" i JOIN "Tenant" t ON t."id" = i."tenantId"
        WHERE i."status" = 'open' AND i."firstPaymentFailedAt" IS NOT NULL AND t."isDemo" = false
        ORDER BY i."firstPaymentFailedAt" ASC LIMIT 200`
    ),
  ]);
  const overdue = rows.map((r) => {
    const daysOverdue = daysOverdueFrom(r.firstPaymentFailedAt, now);
    return {
      invoiceId: r.id,
      tenantId: r.tenantId,
      tenantName: r.name,
      subdomain: r.subdomain,
      amountDueMinor: r.amountDueMinor,
      daysOverdue,
      stage: dunningStage(daysOverdue, graceDays, r.status),
    };
  });
  return { generatedAt: now.toISOString(), mrrMinor: tiers.reduce((s, t) => s + t.mrrMinor, 0), tiers, graceDays, overdue, trend };
}
