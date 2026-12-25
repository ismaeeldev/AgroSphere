// Super Admin audit C-01..: platform KPIs (MRR, plan mix, GMV, leaderboard, signups, churn) equal an INDEPENDENT JS recomputation over
// a known dataset seeded into THROWAWAY tenants. Because the dev DB holds other tenants, every platform metric is measured as
// (after seeding) - (before seeding). Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-c-analytics-db.test.mts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { getPlatformMRRByTier } from "../../lib/billing/platform-mrr";
import { getRangeTotals } from "../../lib/platform-analytics/range-totals";
import { platformAnalyticsDb, getLeaderboard, getPlanTierDistribution, getPlatformGmv, getSignupTrend, getTenantStatusCounts } from "../../lib/platform-analytics-db";

const SUB = `sacan${Date.now().toString(36)}`;
const ids: string[] = [];
let passed = 0;
const ok = (n: string) => { passed++; console.log(`ok - ${n}`); };

async function addOrders(tenantId: string, rows: { total: number; status: string; refunded?: number; dispute?: { amount: number; outcome: "won" | "lost" | null }; currency?: string }[]) {
  const cust = randomUUID();
  await withTenantContext(tenantId, async (tx) => {
    await tx.user.create({ data: { id: cust, tenantId, roles: ["customer"], name: "C", email: `c@${tenantId}.example.test` } });
    for (const r of rows) {
      await tx.order.create({ data: {
        id: randomUUID(), tenantId, customerId: cust, status: r.status as never, subtotal: r.total, tax: 0, total: r.total, currency: r.currency ?? "USD",
        refundedAmount: r.refunded ?? 0, applicationFeeAmount: 0, shippingAddress: {},
        ...(r.dispute ? { disputeAmount: r.dispute.amount, disputeOutcome: r.dispute.outcome } : {}),
      } });
    }
  });
}

async function main() {
  const t1 = await createTenant(`${SUB}a`, "standard", "SA-C standard"); ids.push(t1);
  const t2 = await createTenant(`${SUB}b`, "business", "SA-C business override"); ids.push(t2);
  const t3 = await createTenant(`${SUB}c`, "startup", "SA-C startup suspended"); ids.push(t3);
  await prisma.tenant.update({ where: { id: t2 }, data: { customPriceOverride: 123.45, stripeSubscriptionId: `sub_test_${SUB}b` } }); // F-601: only tenants WITH a subscription are MRR
  await prisma.tenant.update({ where: { id: t1 }, data: { stripeSubscriptionId: `sub_test_${SUB}a` } });
  await prisma.tenant.update({ where: { id: t3 }, data: { status: "suspended", suspendedAt: new Date() } });
  await addOrders(t1, [
    { total: 100, status: "delivered" },
    { total: 80, status: "delivered", refunded: 30 },
    { total: 50, status: "disputed", dispute: { amount: 20, outcome: "lost" } },
    { total: 40, status: "disputed", dispute: { amount: 40, outcome: "won" } },
    { total: 999, status: "pending" },
    { total: 500, status: "cancelled" },
  ]);
  await addOrders(t2, [{ total: 10.5, status: "delivered", currency: "EUR" }, { total: 7.25, status: "delivered" }]);

  // ---- independent recomputation over raw rows, read in the same instant as the functions under test ----
  const now = new Date();
  const [mrrT, mix, gmv, trend, status, plans, tenants, orders] = await Promise.all([
    getPlatformMRRByTier(now), getPlanTierDistribution(), getPlatformGmv(now), getSignupTrend("7d", now), getTenantStatusCounts(),
    prisma.plan.findMany({ select: { tier: true, listPrice: true } }),
    prisma.tenant.findMany({ select: { id: true, isDemo: true, deletedAt: true, status: true, stripeSubscriptionId: true, plan: true, customPriceOverride: true, priceLockedAt: true, lockedPriceMinor: true, createdAt: true, suspendedAt: true } }),
    platformAnalyticsDb.order.findMany({ select: { tenantId: true, status: true, total: true, refundedAmount: true, currency: true, disputeAmount: true, disputeOutcome: true, createdAt: true } }),
  ]);
  const live = tenants.filter((t) => !t.isDemo && !t.deletedAt);
  const list = (t: string) => Math.round(Number(plans.find((p) => p.tier === t)!.listPrice) * 100);
  const lockOpen = (t: (typeof tenants)[number]) => { if (!t.priceLockedAt) return false; const e = new Date(t.priceLockedAt); e.setUTCMonth(e.getUTCMonth() + 12); return e > now; };
  const price = (t: (typeof tenants)[number]) => t.customPriceOverride !== null ? Math.round(Number(t.customPriceOverride) * 100) : lockOpen(t) && t.lockedPriceMinor !== null ? Math.min(t.lockedPriceMinor, list(t.plan)) : list(t.plan);
  for (const tier of ["startup", "standard", "business"] as const) {
    const paying = live.filter((t) => t.status === "active" && t.plan === tier && !!t.stripeSubscriptionId);
    const row = mrrT.find((r) => r.tier === tier)!;
    assert.equal(row.mrrMinor, paying.reduce((x, t) => x + price(t), 0), `MRR ${tier}`);
    assert.equal(row.activeSubscriptions, paying.length, `subs ${tier}`);
    assert.equal(mix[tier], live.filter((t) => ["active", "suspended"].includes(t.status) && t.plan === tier).length, `mix ${tier}`);
  }
  ok("MRR per tier (list / override / locked / suspended excluded) and plan mix equal the independent recomputation");
  assert.equal(status.active, live.filter((t) => t.status === "active").length);
  assert.equal(status.suspended, live.filter((t) => t.status === "suspended").length);
  assert.equal(status.total, live.length);
  ok("tenant status counts");

  const demoIds = new Set(tenants.filter((t) => t.isDemo).map((t) => t.id));
  const REV = new Set(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"]);
  const net = (o: (typeof orders)[number]) => Math.round(Number(o.total) * 100) - Math.round(Number(o.refundedAmount) * 100) - (o.disputeOutcome === "lost" ? Math.min(Math.round(Number(o.disputeAmount ?? o.total) * 100), Math.round(Number(o.total) * 100) - Math.round(Number(o.refundedAmount) * 100)) : 0);
  const counts = (o: (typeof orders)[number]) => REV.has(o.status) || (o.status === "disputed" && o.disputeOutcome === "won");
  const moneyBearing = (o: (typeof orders)[number]) => REV.has(o.status) || (o.status === "disputed" && (o.disputeOutcome === "won" || o.disputeOutcome === "lost"));
  const gOrders = orders.filter((o) => !demoIds.has(o.tenantId) && moneyBearing(o));
  for (const c of new Set(gOrders.map((o) => o.currency))) {
    const exp = gOrders.filter((o) => o.currency === c).reduce((x, o) => x + net(o), 0);
    assert.equal(gmv.find((r) => r.currency === c)?.lifetimeMinor, exp, `GMV lifetime ${c}`);
  }
  ok("GMV lifetime per currency (net of refunds and lost-dispute amount; pending/cancelled excluded) equals the recomputation");

  // leaderboard (C-01): one tenant, revenue and order count must follow the same predicates as GMV / Finance
  const lb = await getLeaderboard("revenue", "all", { limit: 50, now });
  const row = lb.find((r) => r.tenantId === t1);
  assert.ok(row, "t1 on leaderboard");
  assert.equal(row.value, 22000, "leaderboard revenue == GMV net for the tenant (100+50+30+40)");
  const lbo = await getLeaderboard("orders", "all", { limit: 50, now });
  assert.equal(lbo.find((r) => r.tenantId === t1)?.value, 4, "paid orders: delivered, partly refunded, lost dispute with net > 0, won dispute");
  void counts;
  ok("leaderboard revenue + orders reconcile with GMV / Finance order-count predicate");

  // signups / churn in today bucket, 7 filled buckets
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const lastP = trend.points[trend.points.length - 1];
  assert.equal(lastP.bucket, dayKey(now));
  assert.equal(lastP.signups, tenants.filter((t) => !t.isDemo && dayKey(t.createdAt) === dayKey(now)).length);
  assert.equal(lastP.churn, tenants.filter((t) => !t.isDemo && (t.deletedAt || (["suspended", "cancelled"].includes(t.status) && t.suspendedAt)) && dayKey((t.deletedAt ?? t.suspendedAt)!) === dayKey(now)).length);
  assert.equal(trend.points.length, 7);
  assert.equal(lastP.partial, true, "newest bucket flagged partial");
  assert.equal(trend.points.slice(0, -1).every((p) => !p.partial), true);
  ok("signups/churn recomputed per UTC day, 7 filled buckets, newest flagged partial");

  // range totals (comparison path): today window and an empty far-past window vs the same independent rows
  const today = dayKey(now);
  const rt = await getRangeTotals(today, today);
  const inDay = (d: Date | null) => !!d && dayKey(d) === today;
  assert.equal(rt.signups, tenants.filter((t) => !t.isDemo && inDay(t.createdAt)).length, "range signups");
  assert.equal(rt.churn, tenants.filter((t) => !t.isDemo && (t.deletedAt || (["suspended", "cancelled"].includes(t.status) && t.suspendedAt)) && inDay((t.deletedAt ?? t.suspendedAt)!)).length, "range churn");
  for (const c of new Set(gOrders.map((o) => o.currency))) {
    const exp = gOrders.filter((o) => o.currency === c && inDay(o.createdAt)).reduce((x, o) => x + net(o), 0);
    assert.equal(rt.gmv.find((g) => g.currency === c)?.minor ?? 0, exp, `range GMV ${c}`);
  }
  const far = await getRangeTotals("2001-01-01", "2001-01-31");
  assert.deepEqual(far, { signups: 0, churn: 0, gmv: [] }, "empty window is zeros, not an error");
  ok("getRangeTotals (comparison path) equals the independent recomputation for today's window; empty window is zero");
}

main().then(() => console.log(`\n${passed} checks passed`)).catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    for (const id of ids) await purgeTenant(id).catch((e) => console.error("PURGE FAILED", id, e));
    const left = await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "Tenant" WHERE "subdomain" LIKE ${SUB + "%"}`;
    console.log(`purge check: tenants left ${left[0].n}`);
    if (left[0].n) process.exitCode = 1;
    await prisma.$disconnect();
  });
