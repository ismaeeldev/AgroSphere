// audit-a: Finance overview numbers vs an INDEPENDENT recomputation (integer cents, Intl-based local days) on a seeded THROWAWAY dataset (tag auda, purged).
// Covers: every status, partial refund, lost dispute with disputeAmount < total, free order, estimate fees on unpaid orders, tenant time zone window edges.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-finance-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { getFinanceOverview } = await import("../../lib/finance/queries");

const TZ = "Pacific/Auckland";
const fx = await H.seedTenant("business", [10, 25.5, 0.99], [1000, 1000, 1000]);
await prisma.tenant.update({ where: { id: fx.T }, data: { timezone: TZ } });

const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** First instant of the local day `key`, found by bisection (independent of lib/tz). */
function firstInstantOf(key: string): Date {
  let lo = Date.now() - 400 * 86400e3;
  let hi = Date.now() + 2 * 86400e3;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(new Date(mid)) < key) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}
const todayKey = dayKey(new Date());
const keyMinusDays = (n: number) => dayKey(new Date(firstInstantOf(todayKey).getTime() - n * 86400e3 + 12 * 3600e3));
const startKey = keyMinusDays(29);
const windowStart = firstInstantOf(startKey);

type Spec = { tag: string; status: string; total: number; fee: number; refunded?: number; at: Date; lines?: [number, number][]; dispute?: { outcome: "won" | "lost"; amount?: number }; pi?: boolean };
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3);
const specs: Spec[] = [
  { tag: "pc", status: "payment_confirmed", total: 10.01, fee: 0.62, at: hoursAgo(1), lines: [[0, 1]] },
  { tag: "proc", status: "processing", total: 19.99, fee: 0.88, at: hoursAgo(30), lines: [[1, 1]] },
  { tag: "ship", status: "shipped", total: 33.33, fee: 1.27, at: hoursAgo(100), lines: [[0, 3]] },
  { tag: "del-partial", status: "delivered", total: 51.0, fee: 1.78, refunded: 10.0, at: hoursAgo(200), lines: [[1, 2]] },
  { tag: "oversold", status: "payment_confirmed_oversold", total: 5.55, fee: 0.46, at: hoursAgo(5), lines: [[2, 5]] },
  { tag: "refunded", status: "refunded", total: 20.0, fee: 0.88, refunded: 20.0, at: hoursAgo(60), lines: [[0, 2]] },
  { tag: "cancelled-paid", status: "cancelled", total: 15, fee: 0.7, refunded: 15, at: hoursAgo(12), lines: [[0, 1]] }, // customer cancelled a PAID order: refunded, Stripe kept its fee
  { tag: "cancelled-unpaid", status: "cancelled", total: 7.77, fee: 0.5, at: hoursAgo(10), lines: [[0, 1]], pi: false },
  { tag: "pending", status: "pending", total: 3.33, fee: 0.4, at: hoursAgo(2), lines: [[0, 1]] },
  { tag: "failed", status: "payment_failed", total: 4.44, fee: 0.43, at: hoursAgo(3), lines: [[0, 1]] },
  { tag: "disp-open", status: "disputed", total: 50, fee: 1.75, at: hoursAgo(20), lines: [[0, 5]], dispute: undefined },
  { tag: "disp-won", status: "disputed", total: 40, fee: 1.46, at: hoursAgo(21), lines: [[0, 4]], dispute: { outcome: "won" } },
  { tag: "disp-lost-partial", status: "disputed", total: 60, fee: 2.04, refunded: 5, at: hoursAgo(22), lines: [[0, 6]], dispute: { outcome: "lost", amount: 25 } },
  { tag: "free", status: "payment_confirmed", total: 0, fee: 0, at: hoursAgo(4), lines: [[2, 1]] },
  { tag: "edge-in", status: "delivered", total: 12.34, fee: 0.66, at: new Date(windowStart.getTime()), lines: [[0, 1]] },
  { tag: "edge-out", status: "delivered", total: 99.99, fee: 3.2, at: new Date(windowStart.getTime() - 1), lines: [[0, 1]] },
  { tag: "old", status: "delivered", total: 77.77, fee: 2.55, at: hoursAgo(24 * 60), lines: [[0, 1]] },
];
const created = new Map<string, string>();

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("Finance overview == independent recomputation (30d, Pacific/Auckland)", () => {
  it("seed", async () => {
    for (const s of specs) {
      const o = await H.mkOrder(fx, fx.c1, s.lines ?? [[0, 1]], {
        status: s.status, total: s.total, fee: s.fee, refunded: s.refunded, createdAt: s.at,
        ...(s.pi === false ? {} : { pi: s.status === "pending" || s.status === "payment_failed" ? undefined : `pi_${fx.sub}_${s.tag}` }),
        extra: s.dispute !== undefined || s.status === "disputed" ? { disputeReason: "fraudulent", disputeOutcome: s.dispute?.outcome ?? null, disputeAmount: s.dispute?.amount ?? (s.dispute ? s.total : null) } : {},
      });
      created.set(s.tag, o.id);
      // items snapshot price = list price x qty must not exceed anything: top-products uses OrderItem snapshots
    }
    assert.equal(created.size, specs.length);
  });

  it("summary, AOV, refunds, fees and net match", async () => {
    const ov = await getFinanceOverview(fx.T, "30d", { includeTopProducts: true, timezone: TZ });
    const inWindow = specs.filter((s) => s.at.getTime() >= windowStart.getTime());
    const cents = (n: number) => Math.round(n * 100);
    const REV = new Set(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"]);
    let revenue = 0, orders = 0, refunded = 0, refundedCount = 0, fees = 0;
    for (const s of inWindow) {
      const ref = cents(s.refunded ?? 0);
      const tot = cents(s.total);
      if (REV.has(s.status)) { revenue += tot - ref; orders++; }
      else if (s.status === "disputed" && s.dispute?.outcome === "won") { revenue += tot - ref; orders++; }
      else if (s.status === "disputed" && s.dispute?.outcome === "lost") {
        const kept = tot - ref - Math.min(cents(s.dispute.amount ?? s.total), tot - ref);
        revenue += kept;
        if (kept > 0) orders++;
      }
      refunded += s.status === "refunded" ? tot : ref;
      if (s.status === "refunded" || ref > 0) refundedCount++;
      if (REV.has(s.status) || s.status === "refunded" || s.status === "disputed" || (s.status === "cancelled" && s.pi !== false)) fees += cents(s.fee);
    }
    assert.equal(Math.round(ov.summary.revenue * 100), revenue, "revenue");
    assert.equal(ov.summary.orderCount, orders, "orders");
    assert.equal(ov.summary.averageOrderValue, orders ? Math.round(revenue / orders) / 100 : 0, "AOV");
    assert.equal(Math.round(ov.summary.refundedAmount * 100), refunded, "refunded");
    assert.equal(ov.summary.refundedCount, refundedCount, "refunded count");
    assert.equal(Math.round(ov.summary.stripeFees * 100), fees, "stripe fees (captured payments incl. refunded/disputed, never unpaid estimates)");
    assert.equal(Math.round(ov.summary.netToYou * 100), revenue - fees, "net");
    // chart total == KPI total, no negative bucket, 30 buckets keyed by tenant-local day
    assert.equal(ov.series.length, 30);
    assert.equal(ov.series[0].bucket, startKey);
    assert.equal(ov.series[29].bucket, todayKey);
    assert.equal(Math.round(ov.series.reduce((s, p) => s + p.revenue * 100, 0)), revenue);
    assert.equal(ov.series.reduce((s, p) => s + p.orders, 0), orders);
    assert.ok(ov.series.every((p) => p.revenue >= 0));
    // the edge orders: exactly the first instant of the window is in, 1 ms earlier is out
    const edgeBucket = ov.series.find((p) => p.bucket === startKey)!;
    assert.equal(Math.round(edgeBucket.revenue * 100), 1234, "only the 12.34 order sits on the first local day");
    assert.equal(ov.currency, "USD");
    assert.equal(ov.hasAnySales, true);
  });

  it("A-012 the Super Admin usage panel reports the SAME lifetime Stripe fees as the tenant's Finance (every captured payment, incl. refunded / disputed / oversold / cancelled-after-payment)", async () => {
    const { getTenantUsage } = await import("../../lib/billing/metering");
    const usage = await getTenantUsage(fx.T);
    const cents = (n: number) => Math.round(n * 100);
    const REV = new Set(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"]);
    const lifetime = specs.filter((x) => REV.has(x.status) || x.status === "refunded" || x.status === "disputed" || (x.status === "cancelled" && x.pi !== false)).reduce((a, x) => a + cents(x.fee), 0);
    assert.equal(usage!.stripeFees.lifetimeMinor, lifetime);
  });

  it("top products: units and gross line revenue per product over revenue-predicate orders", async () => {
    const ov = await getFinanceOverview(fx.T, "30d", { includeTopProducts: true, timezone: TZ });
    const REV = new Set(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"]);
    const exp = new Map<number, { units: number; cents: number }>();
    for (const s of specs.filter((x) => x.at.getTime() >= windowStart.getTime())) {
      const counts = REV.has(s.status) || (s.status === "disputed" && s.dispute?.outcome === "won");
      if (!counts) continue;
      for (const [i, q] of s.lines ?? []) {
        const e = exp.get(i) ?? { units: 0, cents: 0 };
        e.units += q;
        e.cents += Math.round(fx.products[i].price * 100) * q;
        exp.set(i, e);
      }
    }
    for (const [i, e] of exp) {
      const row = ov.topProducts!.find((r) => r.productId === fx.products[i].id)!;
      assert.ok(row, `product ${i} listed`);
      assert.equal(row.units, e.units, `units p${i}`);
      assert.equal(Math.round(row.revenue * 100), e.cents, `revenue p${i}`);
    }
  });

  it("tenant isolation: a second tenant's order never changes these figures", async () => {
    const other = await H.seedTenant("business", [10], [10]);
    try {
      await H.mkOrder(other, other.c1, [[0, 1]], { status: "delivered", total: 9999, fee: 1, pi: `pi_${other.sub}` });
      const ov = await getFinanceOverview(fx.T, "30d", { includeTopProducts: false, timezone: TZ });
      assert.ok(ov.summary.revenue < 9999);
      const own = await withTenantContext(other.T, (tx) => tx.order.count({ where: { tenantId: other.T } }));
      assert.equal(own, 1);
    } finally {
      await H.purgeAll(other.T);
    }
  });
});
