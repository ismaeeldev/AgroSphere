// Reconciliation: every number the dashboard shows (Finance tiles + series + top products, Home revenue widget + trend,
// Analytics CLV / cohort / product trend / funnel, Diagnosis stats) equals an INDEPENDENT JS calculation over a known dataset
// seeded into THROWAWAY tenants (real Neon). Tenant time zone America/Los_Angeles on purpose: it has a DST end (1 Nov 2026)
// inside the 30-day window and puts "late evening local" orders on the next UTC day.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-analytics-reconcile-db.test.mts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { getFinanceOverview, getRevenueForWindow } from "../../lib/finance/queries";
import { getRevenueWidget } from "../../lib/dashboard-home/widgets";
import { getRevenueTrend } from "../../lib/dashboard-home/panels";
import { getCohortRetention, getCustomerLifetimeValue, getDiagnosisFunnel, getProductPerformanceTrend } from "../../lib/analytics/queries";
import { loadDiagnosisStats } from "../../lib/diagnosis/dashboard";
import { toMinor } from "../../lib/dashboard/chart-math";

const TZ = "America/Los_Angeles";
const SUB = `chartsrec${Date.now().toString(36)}`;
const SUB_B = `${SUB}b`;
let passed = 0;
const ok = (name: string, detail = "") => {
  passed++;
  console.log(`ok - ${name}${detail ? `  [${detail}]` : ""}`);
};

// ---------- independent date helpers (Intl only; deliberately NOT lib/tz) ----------
const fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayKey = (d: Date) => fmtDay.format(d);
const addDays = (k: string, n: number) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** First instant of local day `k`, found by bisection over +-36h around UTC midnight. */
function startOfLocalDay(k: string): Date {
  const [y, m, d] = k.split("-").map(Number);
  let lo = Date.UTC(y, m - 1, d) - 36 * 3600e3;
  let hi = Date.UTC(y, m - 1, d) + 36 * 3600e3;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(new Date(mid)) < k) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}
const monthKey = (d: Date) => dayKey(d).slice(0, 7);
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

// ---------- dataset ----------
type Status = "pending" | "payment_confirmed" | "payment_confirmed_oversold" | "processing" | "shipped" | "delivered" | "cancelled" | "refunded" | "payment_failed" | "disputed";
interface Seed {
  id: string;
  cust: 0 | 1;
  dayAgo: number;
  at: "start" | "end"; // 00:30 local or 23:30 local
  status: Status;
  items: [0 | 1 | 2, number, number][]; // [product index, qty, unit price]
  refunded?: number;
  fee?: number;
  dispute?: { outcome: "won" | "lost" | null; amount: number };
}
const PRICES = [10, 25.5, 3.33];
const seeds: Seed[] = [
  { id: "A", cust: 0, dayAgo: 0, at: "start", status: "payment_confirmed", items: [[0, 4, 10]], fee: 1.46 },
  { id: "B", cust: 1, dayAgo: 0, at: "end", status: "processing", items: [[1, 2, 25.5]], fee: 1.78 },
  { id: "C", cust: 0, dayAgo: 1, at: "end", status: "shipped", items: [[2, 3, 3.33]], fee: 0.59 },
  { id: "D", cust: 1, dayAgo: 1, at: "start", status: "delivered", items: [[0, 1, 10], [1, 1, 25.5]], refunded: 5, fee: 1.33 },
  { id: "E", cust: 0, dayAgo: 2, at: "start", status: "payment_confirmed_oversold", items: [[0, 2, 10]], fee: 0.88 },
  { id: "F", cust: 1, dayAgo: 3, at: "start", status: "refunded", items: [[1, 4, 25.5]], fee: 3.31 },
  { id: "G", cust: 0, dayAgo: 4, at: "start", status: "cancelled", items: [[0, 5, 10]] },
  { id: "H", cust: 1, dayAgo: 5, at: "start", status: "pending", items: [[0, 1, 10]] },
  { id: "I", cust: 0, dayAgo: 6, at: "start", status: "payment_failed", items: [[0, 1, 10]] },
  { id: "J", cust: 1, dayAgo: 8, at: "end", status: "disputed", items: [[0, 6, 10]], dispute: { outcome: "won", amount: 60 }, fee: 2.1 },
  { id: "K", cust: 0, dayAgo: 9, at: "start", status: "disputed", items: [[0, 8, 10]], dispute: { outcome: "lost", amount: 30 }, fee: 2.5 },
  { id: "L", cust: 1, dayAgo: 10, at: "start", status: "disputed", items: [[0, 7, 10]], dispute: { outcome: null, amount: 70 }, fee: 2.2 },
  { id: "M", cust: 0, dayAgo: 20, at: "start", status: "delivered", items: [[0, 3, 10]], fee: 1.17 },
  { id: "N", cust: 1, dayAgo: 35, at: "start", status: "delivered", items: [[0, 10, 10]], fee: 3.3 },
  { id: "P", cust: 0, dayAgo: 31, at: "end", status: "delivered", items: [[1, 2, 25.5]], fee: 1.8 },
  { id: "O", cust: 1, dayAgo: 100, at: "start", status: "delivered", items: [[1, 1, 25.5]], fee: 0.9 },
];
const REV = new Set<Status>(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"]);
const SPEND = new Set<Status>(["payment_confirmed", "processing", "shipped", "delivered"]);
const cents = (n: number) => Math.round(n * 100);
const totalOf = (s: Seed) => s.items.reduce((a, [, q, p]) => a + cents(q * p), 0); // integer cents
const refundedOf = (s: Seed) => cents(s.refunded ?? 0);
const isWon = (s: Seed) => s.status === "disputed" && s.dispute?.outcome === "won";
const isLost = (s: Seed) => s.status === "disputed" && s.dispute?.outcome === "lost";
const netOf = (s: Seed) => {
  if (!(REV.has(s.status) || isWon(s) || isLost(s))) return 0;
  const afterRefund = totalOf(s) - refundedOf(s);
  return isLost(s) ? afterRefund - Math.min(cents(s.dispute!.amount), afterRefund) : afterRefund;
};
const isPaidOrder = (s: Seed) => REV.has(s.status) || isWon(s) || (isLost(s) && netOf(s) > 0);
const isRevenueRow = (s: Seed) => REV.has(s.status) || isWon(s); // revenuePredicate (top products, trend)

const now = new Date();
const today = dayKey(now);
const instant = (s: Seed): Date => {
  const k = addDays(today, -s.dayAgo);
  return s.at === "start" ? new Date(startOfLocalDay(k).getTime() + 30 * 60e3) : new Date(startOfLocalDay(addDays(k, 1)).getTime() - 30 * 60e3);
};
const dayOf = (s: Seed) => dayKey(instant(s));

let tenantId = "";
let tenantB = "";
let productIds: string[] = [];
const orderIds = new Map<string, string>();

async function seed() {
  tenantId = await createTenant(SUB, "business", "Charts reconcile A");
  tenantB = await createTenant(SUB_B, "business", "Charts reconcile B");
  await prisma.tenant.update({ where: { id: tenantId }, data: { timezone: TZ, defaultCurrency: "USD" } });
  const custIds = [randomUUID(), randomUUID()];
  const catId = randomUUID();
  productIds = [randomUUID(), randomUUID(), randomUUID()];
  const monthsAgo = (n: number) => new Date(startOfLocalDay(`${addMonths(today.slice(0, 7), -n)}-15`).getTime() + 12 * 3600e3);
  await withTenantContext(tenantId, async (tx) => {
    await tx.category.create({ data: { id: catId, tenantId, name: "Cat" } });
    for (let i = 0; i < 3; i++) await tx.product.create({ data: { id: productIds[i], tenantId, categoryId: catId, name: `Prod ${i}`, description: "d", price: PRICES[i], stock: 100 } });
    // cohort fixtures: customer 0 signed up 3 months ago, customer 1 two months ago
    for (let i = 0; i < 2; i++) await tx.user.create({ data: { id: custIds[i], tenantId, roles: ["customer"], name: `Cust ${i}`, email: `c${i}@${SUB}.example.test`, createdAt: monthsAgo(3 - i) } });
    await tx.order.createMany({
      data: seeds.map((s) => {
        const total = totalOf(s) / 100;
        const id = randomUUID();
        orderIds.set(s.id, id);
        return {
          id,
          tenantId,
          customerId: custIds[s.cust],
          status: s.status,
          subtotal: total,
          tax: 0,
          total,
          applicationFeeAmount: s.fee ?? 0,
          shippingAddress: {},
          refundedAmount: (s.refunded ?? 0),
          disputeOutcome: s.dispute?.outcome ?? null,
          disputeAmount: s.dispute ? s.dispute.amount : null,
          disputeReason: s.dispute ? "fraudulent" : null,
          createdAt: instant(s),
        };
      }),
    });
    await tx.orderItem.createMany({
      data: seeds.flatMap((s) => s.items.map(([pi, q, p]) => ({ id: randomUUID(), orderId: orderIds.get(s.id)!, productId: productIds[pi], name: `Prod ${pi}`, price: p, quantity: q }))),
    });
    // diagnosis fixtures (funnel + tile): 1 synthetic (must be excluded everywhere), others real
    const paid = orderIds.get("A")!;
    const failedOrd = orderIds.get("H")!; // pending order: not a paid order
    await tx.diagnosisRequest.createMany({
      data: [
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "complete", detectedDisease: "Rust", belowConfidenceThreshold: false, resultingOrderId: paid },
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "complete", detectedDisease: "Blight", belowConfidenceThreshold: false, resultingOrderId: failedOrd },
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "complete", detectedDisease: "Healthy", belowConfidenceThreshold: false },
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "complete", detectedDisease: "Mildew", belowConfidenceThreshold: true },
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "failed" },
        { tenantId, anonymousId: "anon-rec", kindwiseResponse: {}, status: "complete", detectedDisease: "Rust", belowConfidenceThreshold: false, isSyntheticCheck: true },
      ],
    });
  });
  // tenant B: one big order that must never leak into A
  await prisma.tenant.update({ where: { id: tenantB }, data: { timezone: TZ } });
  await withTenantContext(tenantB, async (tx) => {
    const c = randomUUID();
    const cat = randomUUID();
    const p = randomUUID();
    await tx.category.create({ data: { id: cat, tenantId: tenantB, name: "CatB" } });
    await tx.product.create({ data: { id: p, tenantId: tenantB, categoryId: cat, name: "ProdB", description: "d", price: 999, stock: 1 } });
    await tx.user.create({ data: { id: c, tenantId: tenantB, roles: ["customer"], name: "CB", email: `cb@${SUB}.example.test` } });
    const o = randomUUID();
    await tx.order.create({ data: { id: o, tenantId: tenantB, customerId: c, status: "delivered", subtotal: 9999, tax: 0, total: 9999, applicationFeeAmount: 0, shippingAddress: {}, createdAt: instant(seeds[0]) } });
    await tx.orderItem.create({ data: { id: randomUUID(), orderId: o, productId: p, name: "ProdB", price: 999, quantity: 10 } });
  });
}

// ---------- expectations ----------
const inWindow = (s: Seed, fromDay: string, toDay: string) => dayOf(s) >= fromDay && dayOf(s) <= toDay;

async function financeRange(range: "7d" | "30d" | "90d" | "ytd") {
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const from = range === "ytd" ? `${today.slice(0, 4)}-01-01` : addDays(today, -(days - 1));
  const rows = seeds.filter((s) => inWindow(s, from, today));
  const o = await getFinanceOverview(tenantId, range, { includeTopProducts: true, timezone: TZ });

  const expRevenue = rows.reduce((a, s) => a + netOf(s), 0);
  const expOrders = rows.filter(isPaidOrder).length;
  assert.equal(toMinor(o.summary.revenue), expRevenue, `${range} revenue`);
  assert.equal(o.summary.orderCount, expOrders, `${range} orders`);
  const expAov = expOrders ? Math.round(expRevenue / expOrders) / 100 : 0;
  assert.equal(o.summary.averageOrderValue, expAov, `${range} AOV`);
  const expRefund = rows.reduce((a, s) => a + (s.status === "refunded" ? totalOf(s) : refundedOf(s)), 0);
  assert.equal(toMinor(o.summary.refundedAmount), expRefund, `${range} refunded`);
  assert.equal(o.summary.refundedCount, rows.filter((s) => s.status === "refunded" || refundedOf(s) > 0).length, `${range} refunded count`);
  const feeBearing = (s: Seed) => REV.has(s.status) || s.status === "refunded" || s.status === "disputed";
  const expFees = rows.filter(feeBearing).reduce((a, s) => a + cents(s.fee ?? 0), 0);
  assert.equal(toMinor(o.summary.stripeFees), expFees, `${range} stripe fees`);
  assert.equal(toMinor(o.summary.netToYou), expRevenue - expFees, `${range} net to you`);

  // series: zero-filled, one bucket per local day / month, sums reconcile to the tiles
  let expKeys: string[];
  if (range === "ytd") {
    expKeys = [];
    for (let m = `${today.slice(0, 4)}-01`; m <= today.slice(0, 7); m = addMonths(m, 1)) expKeys.push(`${m}-01`);
  } else expKeys = Array.from({ length: days }, (_, i) => addDays(today, -(days - 1 - i)));
  assert.deepEqual(o.series.map((p) => p.bucket), expKeys, `${range} bucket keys (zero-filled, tenant-local)`);
  for (const p of o.series) {
    const inB = rows.filter((s) => (range === "ytd" ? dayOf(s).slice(0, 7) === p.bucket.slice(0, 7) : dayOf(s) === p.bucket));
    assert.equal(toMinor(p.revenue), inB.reduce((a, s) => a + netOf(s), 0), `${range} bucket ${p.bucket} revenue`);
    assert.equal(p.orders, inB.filter(isPaidOrder).length, `${range} bucket ${p.bucket} orders`);
  }
  assert.equal(o.series.reduce((a, p) => a + toMinor(p.revenue), 0), toMinor(o.summary.revenue), `${range} chart total == KPI total`);
  assert.equal(o.series.reduce((a, p) => a + p.orders, 0), o.summary.orderCount, `${range} chart orders == KPI orders`);
  ok(`finance ${range}: revenue ${(expRevenue / 100).toFixed(2)}, orders ${expOrders}, AOV ${expAov}, refunds ${(expRefund / 100).toFixed(2)}, fees ${(expFees / 100).toFixed(2)}, ${o.series.length} buckets`);

  // top products: units/revenue/orders per product over revenuePredicate orders; previous window units
  if (range !== "ytd") {
    const prevFrom = addDays(today, -(2 * days - 1));
    const prevTo = addDays(today, -days);
    const agg = (rs: Seed[]) => {
      const m = new Map<number, { units: number; rev: number; orders: Set<string> }>();
      for (const s of rs.filter(isRevenueRow)) for (const [pi, q, p] of s.items) {
        const e = m.get(pi) ?? { units: 0, rev: 0, orders: new Set<string>() };
        e.units += q;
        e.rev += cents(q * p);
        e.orders.add(s.id);
        m.set(pi, e);
      }
      return m;
    };
    const cur = agg(rows);
    const prev = agg(seeds.filter((s) => inWindow(s, prevFrom, prevTo)));
    const exp = [...cur.entries()].sort((a, b) => b[1].units - a[1].units || b[1].rev - a[1].rev || (productIds[a[0]] < productIds[b[0]] ? -1 : 1));
    assert.deepEqual(
      o.topProducts!.map((t) => [t.productId, t.units, toMinor(t.revenue), t.orders, t.previousUnits]),
      exp.map(([pi, e]) => [productIds[pi], e.units, e.rev, e.orders.size, prev.get(pi)?.units ?? null]),
      `${range} top products`,
    );
    ok(`finance ${range}: top products reconcile (${exp.length} rows incl. previous-window units)`);
  }
  return o;
}

async function main() {
  console.log(`seeding throwaway tenants ${SUB} / ${SUB_B} (tz ${TZ}, today local ${today}, ${seeds.length} orders)`);
  await seed();
  ok("seeded throwaway tenants");

  for (const r of ["7d", "30d", "90d", "ytd"] as const) await financeRange(r);

  // Time zone: order B is at 23:30 local today = next UTC day; it must sit in TODAY's local bucket
  const o30 = await getFinanceOverview(tenantId, "30d", { includeTopProducts: false, timezone: TZ });
  const bB = o30.series.find((p) => p.bucket === today)!;
  assert.ok(toMinor(bB.revenue) >= 5100, "23:30 local order is in today's bucket");
  assert.notEqual(instant(seeds[1]).toISOString().slice(0, 10), today === instant(seeds[1]).toISOString().slice(0, 10) ? "x" : today); // sanity: only meaningful when UTC day differs
  ok("time zone: 23:30 local order bucketed on the local day (not the UTC day)", `UTC ${instant(seeds[1]).toISOString()} -> local ${today}`);

  // Semantics documented in docs/DASHBOARD-ANALYTICS-ACCURACY.md
  const k = seeds.find((s) => s.id === "K")!;
  assert.equal(netOf(k), 5000);
  assert.ok(isPaidOrder(k), "partially lost dispute keeps 50.00 and counts as an order (AOV fix)");
  ok("lost dispute: net 50.00 of 80.00 counted once as revenue AND as an order (AOV numerator/denominator consistent)");

  // Home widget + trend reuse the same rules
  const [{ monthStartLocal }] = [{ monthStartLocal: `${today.slice(0, 7)}-01` }];
  const mtd = seeds.filter((s) => dayOf(s) >= monthStartLocal && dayOf(s) <= today);
  const w = await getRevenueWidget(tenantId, now);
  assert.equal(w.revenueMinor, mtd.reduce((a, s) => a + netOf(s), 0), "home revenue MTD");
  assert.equal(w.orderCount, mtd.filter(isPaidOrder).length, "home order count MTD");
  const dom = Number(today.slice(8));
  const prevMonth = addMonths(today.slice(0, 7), -1);
  const prevFrom = `${prevMonth}-01`;
  const prevTo = `${prevMonth}-${String(Math.min(dom, new Date(Date.UTC(Number(prevMonth.slice(0, 4)), Number(prevMonth.slice(5)), 0)).getUTCDate())).padStart(2, "0")}`;
  const prevRows = seeds.filter((s) => dayOf(s) >= prevFrom && dayOf(s) <= prevTo);
  assert.equal(w.previousMinor, prevRows.reduce((a, s) => a + netOf(s), 0), "home previous-period revenue (same days last month)");
  const expPct = w.previousMinor > 0 ? Math.round(((w.revenueMinor - w.previousMinor) / w.previousMinor) * 1000) / 10 : null;
  assert.equal(w.changePercent, expPct, "home growth %");
  ok(`home revenue widget: MTD ${(w.revenueMinor / 100).toFixed(2)} vs same days last month ${(w.previousMinor / 100).toFixed(2)} -> ${expPct === null ? "n/a" : `${expPct}%`}`);
  const trend = await getRevenueTrend(tenantId);
  assert.deepEqual(trend.series, o30.series, "home 30d trend == finance 30d series");
  assert.equal(trend.total, o30.summary.revenue);
  ok("home trend series and total are identical to the Finance 30d series");
  const win = await getRevenueForWindow(tenantId, startOfLocalDay(addDays(today, -29)), startOfLocalDay(addDays(today, 1)));
  assert.equal(win.revenueMinor, toMinor(o30.summary.revenue));
  assert.equal(win.orderCount, o30.summary.orderCount);
  ok("getRevenueForWindow (home) == getFinanceOverview summary for the same window");

  // Tenant isolation: tenant B's 9,999.00 order never appears for A, and vice versa
  const oB = await getFinanceOverview(tenantB, "30d", { includeTopProducts: true, timezone: TZ });
  assert.equal(toMinor(oB.summary.revenue), 999900);
  assert.equal(oB.summary.orderCount, 1);
  assert.equal(oB.topProducts!.length, 1);
  assert.ok(!o30.topProducts || o30.topProducts.every((t) => productIds.includes(t.productId)));
  const leak = await withTenantContext(tenantId, (tx) => tx.order.count({ where: { tenantId: tenantB } }));
  assert.equal(leak, 0, "RLS: tenant A context cannot read tenant B orders even when asking for them");
  ok("tenant isolation: A sees none of B's orders (RLS + predicate); B sees only its own 9,999.00");

  // ---- Analytics ----
  const clvSeeds = seeds.filter((s) => SPEND.has(s.status));
  const spend = [0, 1].map((c) => clvSeeds.filter((s) => s.cust === c).reduce((a, s) => a + (totalOf(s) - refundedOf(s)), 0)).filter((v) => v > 0);
  const clv = await getCustomerLifetimeValue(tenantId);
  assert.equal(clv.payingCustomers, spend.length);
  assert.equal(clv.averageMinor, Math.round(spend.reduce((a, b) => a + b, 0) / spend.length));
  ok(`analytics CLV: ${(clv.averageMinor / 100).toFixed(2)} across ${clv.payingCustomers} paying customers`);

  const trendA = await getProductPerformanceTrend(tenantId, now, TZ);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(today.slice(0, 7), -5 + i));
  assert.deepEqual(trendA.months, months);
  const prodTot = new Map<number, number[]>();
  for (const s of seeds.filter(isRevenueRow)) {
    const mi = months.indexOf(dayOf(s).slice(0, 7));
    if (mi < 0) continue;
    for (const [pi, q, p] of s.items) {
      const arr = prodTot.get(pi) ?? Array(6).fill(0);
      arr[mi] += cents(q * p);
      prodTot.set(pi, arr);
    }
  }
  const expTrend = [...prodTot.entries()].map(([pi, arr]) => ({ id: productIds[pi], arr, tot: arr.reduce((a, b) => a + b, 0) })).sort((a, b) => b.tot - a.tot || (a.id < b.id ? -1 : 1));
  assert.deepEqual(trendA.products.map((p) => [p.productId, p.totalMinor, p.seriesMinor]), expTrend.map((e) => [e.id, e.tot, e.arr]));
  ok(`analytics product trend: ${expTrend.length} products x 6 tenant-local months reconcile to the cent`);

  const coh = await getCohortRetention(tenantId, now, TZ);
  const cohKeys = [addMonths(today.slice(0, 7), -3), addMonths(today.slice(0, 7), -2)];
  for (const [ci, key] of cohKeys.entries()) {
    const row = coh.find((r) => r.cohort === key);
    assert.ok(row, `cohort ${key}`);
    assert.equal(row.size, 1);
    const elapsed = 3 - ci; // months since the signup month
    for (let kk = 0; kk < 12; kk++) {
      if (kk > elapsed) { assert.equal(row.cells[kk], null, `${key} M${kk} not reached`); continue; }
      const ym = addMonths(key, kk);
      const active = seeds.some((s) => s.cust === ci && SPEND.has(s.status) && dayOf(s).slice(0, 7) === ym);
      assert.equal(row.cells[kk], active ? 100 : 0, `${key} M${kk}`);
    }
  }
  ok("analytics cohort retention: signup-month cells (0/100%, null beyond today) match independent calculation");

  const f = await getDiagnosisFunnel(tenantId);
  assert.deepEqual(f, { submitted: 5, recommendationGiven: 2, orderPlaced: 1 });
  ok("analytics funnel: submitted 5 (synthetic excluded), recommendation 2 (below-floor, healthy, failed excluded), paid order 1 (pending order excluded)");
  const stats = await loadDiagnosisStats(tenantId);
  assert.deepEqual(stats, { total: 5, below: 1, ordered: 1 });
  assert.equal(stats.total, f.submitted, "diagnosis tile total == funnel submitted");
  ok("diagnosis tiles {total 5, below 1, ordered 1} == funnel; synthetic row excluded (fix)");
}

main()
  .then(() => console.log(`\n${passed} checks passed`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const id of [tenantId, tenantB]) if (id) await withTenantContext(id, async (tx) => { await tx.$executeRawUnsafe(`DELETE FROM "OrderItem" WHERE "orderId" IN (SELECT id FROM "Order" WHERE "tenantId" = $1)`, id); await tx.$executeRawUnsafe(`DELETE FROM "DiagnosisRequest" WHERE "tenantId" = $1`, id); await tx.$executeRawUnsafe(`DELETE FROM "Order" WHERE "tenantId" = $1`, id); }).then(() => purgeTenant(id)).catch((e) => console.error("PURGE FAILED", id, e));
    // Prove the purge worked: no tenant row and no order/user row may remain for either throwaway tenant.
    try {
      const ids = [tenantId, tenantB].filter(Boolean) as string[];
      const t = await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "Tenant" WHERE "subdomain" IN (${SUB}, ${SUB_B})`;
      const o = ids.length ? await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "Order" WHERE "tenantId" = ANY(${ids}::text[])` : [{ n: 0 }];
      console.log(`purge check: tenants left ${t[0].n}, orders left ${o[0].n}`);
      if (t[0].n !== 0 || o[0].n !== 0) process.exitCode = 1;
    } catch (e) { console.error("PURGE CHECK FAILED", e); process.exitCode = 1; }
    console.log(`purged throwaway tenants ${SUB}, ${SUB_B}`);
    await prisma.$disconnect();
  });
