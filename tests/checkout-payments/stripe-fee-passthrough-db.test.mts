// Real Neon, THROWAWAY demo-like tenant (tag pf1), purged with deleteThrowawayDemoTenant. Checks the new Order columns, demo seed
// consistency, the Finance fee aggregates, and the reconciliation's REAL DB dependencies (fake Stripe only).
// Run: npx tsx --env-file=.env.local tests/checkout-payments/stripe-fee-passthrough-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { getFinanceOverview } = await import("../../lib/finance/queries");
const { reconcileOrderStripeFee, defaultFeeReconcileDeps } = await import("../../lib/payments/fee-reconcile");
const { estimateStripeFeeMinor } = await import("../../lib/payments/stripe-fee");

const sub = `pf1-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };
try {
  const { tenantId: T } = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const orders = await withTenantContext(T, (tx) => tx.order.findMany({ where: { tenantId: T }, select: { id: true, status: true, total: true, applicationFeeAmount: true, stripeFeeEstimateMinor: true, stripeFeeActualMinor: true, feeReconciledAt: true, feeVariance: true } }));
  const paid = orders.filter((o) => ["payment_confirmed", "processing", "shipped", "delivered", "refunded"].includes(o.status));
  assert.ok(paid.length > 0);
  for (const o of paid) {
    const minor = estimateStripeFeeMinor(Math.round(Number(o.total) * 100), "USD");
    assert.equal(Math.round(Number(o.applicationFeeAmount) * 100), minor, o.id);
    assert.equal(o.stripeFeeActualMinor, minor);
    assert.ok(o.feeReconciledAt);
    assert.ok(Math.round(Number(o.applicationFeeAmount) * 100) !== Math.round(Number(o.total) * 0.5), "not the old 0.5%");
  }
  for (const o of orders.filter((x) => !paid.includes(x))) assert.equal(Number(o.applicationFeeAmount), 0);
  ok(`demo seed: ${paid.length} paid orders carry the Stripe fee estimate = actual (refunded orders keep the fee), unpaid carry 0`);

  const ov = await getFinanceOverview(T, "ytd", { includeTopProducts: false });
  const win = await withTenantContext(T, (tx) => tx.$queryRaw<{ fees: string }[]>`SELECT COALESCE(SUM("applicationFeeAmount"),0)::text AS fees FROM "Order" WHERE "tenantId"=${T} AND status IN ('payment_confirmed','payment_confirmed_oversold','processing','shipped','delivered','refunded','disputed') AND "createdAt" >= date_trunc('year', now())`);
  assert.ok(Math.abs(ov.summary.stripeFees - Number(win[0].fees)) < 0.005);
  assert.ok(Math.abs(ov.summary.netToYou - (ov.summary.revenue - ov.summary.stripeFees)) < 0.011);
  assert.ok(ov.summary.stripeFees > 0 && ov.summary.stripeFees < ov.summary.revenue);
  ok(`finance: revenue ${ov.summary.revenue} - Stripe fees ${ov.summary.stripeFees} = net ${ov.summary.netToYou}`);

  // Reconcile against the real DB with a fake Stripe: shortfall (actual > estimate), then replay.
  const target = paid.find((o) => o.status === "delivered")!;
  await withTenantContext(T, (tx) => tx.order.update({ where: { id: target.id }, data: { stripePaymentIntentId: `pi_${sub}`, feeReconciledAt: null, stripeFeeActualMinor: null, feeVariance: null } }));
  const est = Math.round(Number(target.applicationFeeAmount) * 100);
  const actual = est + 17;
  const calls: string[] = [];
  const fake = {
    ...defaultFeeReconcileDeps,
    retrieveFacts: async () => ({ chargeId: "ch", currency: "USD", feeActualMinor: actual, applicationFeeId: "fee", applicationFeeAmountMinor: est, applicationFeeRefundedMinor: 0, transferId: "tr", transferAmountMinor: 999999, transferReversedMinor: 0 }),
    refundApplicationFee: async () => { calls.push("refund"); },
    reverseTransfer: async (_i: string, amt: number, key: string) => { calls.push(`reverse:${amt}:${key}`); },
  };
  const r = await reconcileOrderStripeFee(T, target.id, fake);
  assert.equal(r.status, "reconciled");
  assert.deepEqual(calls, [`reverse:17:${target.id}:fee-reconcile:reverse:17`]);
  const row = await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id: target.id }, select: { applicationFeeAmount: true, stripeFeeActualMinor: true, feeReconciledAt: true, feeVariance: true } }));
  assert.equal(Math.round(Number(row.applicationFeeAmount) * 100), actual);
  assert.equal(row.stripeFeeActualMinor, actual);
  assert.equal(Number(row.feeVariance), 0.17);
  assert.ok(row.feeReconciledAt);
  const again = await reconcileOrderStripeFee(T, target.id, fake);
  assert.equal(again.status, "already_reconciled");
  assert.equal(calls.length, 1);
  ok("reconcile writes actual fee, variance 0.17, application fee = actual; replay is a no-op");

  // failure path persists variance, leaves feeReconciledAt null
  await withTenantContext(T, (tx) => tx.order.update({ where: { id: target.id }, data: { feeReconciledAt: null, stripeFeeActualMinor: null, feeVariance: null, applicationFeeAmount: est / 100 } }));
  const bad = { ...fake, reverseTransfer: async () => { throw new Error("stripe down"); } };
  const f = await reconcileOrderStripeFee(T, target.id, bad);
  assert.equal(f.status, "failed");
  const row2 = await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id: target.id }, select: { feeReconciledAt: true, feeVariance: true, stripeFeeActualMinor: true } }));
  assert.equal(row2.feeReconciledAt, null);
  assert.equal(Number(row2.feeVariance), 0.17);
  assert.equal(row2.stripeFeeActualMinor, actual);
  ok("failed adjustment records the variance and stays unreconciled (retry-able)");
} finally {
  await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "pf1" } } });
  console.log("leftover pf1 tenants:", left);
  await prisma.$disconnect();
  if (left !== 0) process.exitCode = 1;
}
console.log(`${pass}/4 passed`);
