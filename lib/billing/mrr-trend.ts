import { withPlatformContext } from "@/lib/auth-db";

// Module 13.1 follow-up - platform revenue trend for /super-admin/billing.
//
// Honest definition: MRR itself is a point-in-time figure of CURRENT prices (lib/billing/platform-mrr.ts) and no historical MRR series is
// stored, so the trend is built from what WAS billed: PlatformInvoice rows with status 'paid' (non-demo tenants), summed by paidAt in
// INTEGER MINOR UNITS. "current" = the last 30 days, "previous" = the 30 days before that (a monthly-billed platform's paid total over a
// 30-day window approximates its MRR). The % change is computed in integer basis points (no float money math).
export const TREND_DAY_MS = 86_400_000;
export const TREND_BUCKETS = 6; // 6 x 10-day buckets = 60 days, oldest first, for the sparkline

export interface MrrTrend {
  currentMinor: number;
  previousMinor: number;
  /** Basis points (1% = 100), rounded half away from zero; null when the previous window is 0 (change undefined). */
  changeBps: number | null;
  /** Paid minor units per 10-day bucket, OLDEST first, length TREND_BUCKETS. */
  buckets: number[];
}

/** Pure + exact: integer basis points of (cur - prev) / prev. */
export function changeBasisPoints(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  const num = (current - previous) * 10_000;
  const q = Math.abs(num) / previous;
  const r = Math.round(q);
  return num < 0 ? -r : r;
}

/** Pure: bucketIndexFromNow 0 = the newest 10 days. Rows outside the 60-day span are ignored. */
export function buildMrrTrend(rows: { bucket: number; totalMinor: number }[]): MrrTrend {
  const fromNow = new Array<number>(TREND_BUCKETS).fill(0);
  for (const r of rows) {
    if (Number.isInteger(r.bucket) && r.bucket >= 0 && r.bucket < TREND_BUCKETS && Number.isFinite(r.totalMinor)) fromNow[r.bucket] += r.totalMinor;
  }
  // newest 3 buckets = last 30 days, older 3 = the 30 days before.
  const currentMinor = fromNow[0] + fromNow[1] + fromNow[2];
  const previousMinor = fromNow[3] + fromNow[4] + fromNow[5];
  return { currentMinor, previousMinor, changeBps: changeBasisPoints(currentMinor, previousMinor), buckets: [...fromNow].reverse() };
}

export async function getMrrTrend(now: Date = new Date()): Promise<MrrTrend> {
  const rows = await withPlatformContext((tx) =>
    tx.$queryRaw<{ bucket: number; total: bigint }[]>`
      SELECT floor(extract(epoch FROM (${now}::timestamp - i."paidAt")) / 864000)::int AS bucket,
             COALESCE(sum(i."amountPaidMinor"), 0)::bigint AS total
      FROM "PlatformInvoice" i JOIN "Tenant" t ON t."id" = i."tenantId"
      WHERE i."status" = 'paid' AND i."paidAt" IS NOT NULL AND t."isDemo" = false
        AND i."paidAt" <= ${now}::timestamp AND i."paidAt" > ${now}::timestamp - interval '60 days'
      GROUP BY 1`
  );
  return buildMrrTrend(rows.map((r) => ({ bucket: r.bucket, totalMinor: Number(r.total) })));
}
