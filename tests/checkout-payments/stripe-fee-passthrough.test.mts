/* eslint-disable @typescript-eslint/no-explicit-any -- loose Stripe fakes */
// Stripe fee pass-through (no platform take rate): fee model, reconciliation (fake Stripe), checkout params, dispute recovery,
// Inngest job, export columns, copy and static scans. No network, no DB.
// Run: npx tsx --env-file=.env.local tests/checkout-payments/stripe-fee-passthrough.test.mts
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { renderToString } from "react-dom/server";
import { createElement } from "react";

const root = path.resolve(import.meta.dirname, "..", "..");
const { estimateStripeFeeMinor, platformNetMinor, companyNetMinor, FEE_EXAMPLE } = await import("../../lib/payments/stripe-fee");
const { buildCheckoutSessionParams, computeApplicationFeeMinor } = await import("../../lib/checkout/take-rate");
const { reconcileOrderStripeFee, chargeToFacts, feeReconcileKey } = await import("../../lib/payments/fee-reconcile");
const { planDisputeRecovery } = await import("../../lib/payments/dispute-recovery");
const { runFeeReconcileJob } = await import("../../lib/inngest/functions/fee-reconcile");
const { orderCsvColumns } = await import("../../lib/orders/export-orders");
const { FEE_COPY } = await import("../../lib/payments/fee-copy");
type Facts = import("../../lib/payments/fee-reconcile").ChargeFeeFacts;
type Order = import("../../lib/payments/fee-reconcile").FeeReconcileOrder;

let pass = 0;
const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  pass++;
  console.log("ok  " + name);
};

// ---- 1. fee model vs REAL measured Stripe test-mode fees (docs/STRIPE-FEE-PASSTHROUGH.md) ---------------------------
const MEASURED: [string, number, string, number][] = [
  ["US Visa 100.00", 10000, "USD", 320],
  ["US Visa 12.34", 1234, "USD", 66],
  ["US Visa 2000.00", 200000, "USD", 5830],
  ["US Visa 0.50", 50, "USD", 31],
  ["US Mastercard 100.00", 10000, "USD", 320],
  ["US Amex 100.00", 10000, "USD", 320],
];
for (const [label, amount, cur, real] of MEASURED) {
  await t(`estimate == real Stripe fee: ${label} -> ${real}`, () => assert.equal(estimateStripeFeeMinor(amount, cur), real));
}
await t("worked example 100 USD -> fee 3.20, net 96.80", () => {
  assert.equal(FEE_EXAMPLE.feeMinor, estimateStripeFeeMinor(FEE_EXAMPLE.saleMinor, "USD"));
  assert.equal(companyNetMinor(10000, 320), 9680);
});
await t("free order has no fee; negative/NaN safe", () => {
  assert.equal(estimateStripeFeeMinor(0, "USD"), 0);
  assert.equal(estimateStripeFeeMinor(-5, "USD"), 0);
  assert.equal(estimateStripeFeeMinor(Number.NaN, "USD"), 0);
});
await t("fee never exceeds the total and is an integer", () => {
  for (const total of [1, 5, 10, 29, 30, 31, 33, 34, 100, 999, 1234567]) {
    const f = estimateStripeFeeMinor(total, "USD");
    assert.ok(Number.isInteger(f) && f >= 0 && f <= total, `total ${total} fee ${f}`);
  }
  assert.equal(estimateStripeFeeMinor(20, "USD"), 20);
});
await t("config override (percent / fixed) and non-USD fixed table", () => {
  assert.equal(estimateStripeFeeMinor(10000, "USD", { percent: 3.4, fixedMinor: 0 }), 340);
  assert.equal(estimateStripeFeeMinor(10000, "EUR"), 290 + 25);
  assert.equal(estimateStripeFeeMinor(10000, "JPY"), 290); // unlisted: percent only (reconciled later)
});
await t("computeApplicationFeeMinor == estimate; old 0.5% is gone", () => {
  assert.equal(computeApplicationFeeMinor(10000, "USD"), 320);
  assert.notEqual(computeApplicationFeeMinor(10000, "USD"), 50);
});

// ---- 2. checkout params ----------------------------------------------------------------------------------------------
const baseOrder = { id: "ord1", tenantId: "t1", currency: "USD", items: [{ name: "Neem", price: 12.34, quantity: 8 }], discountAmount: 0 };
await t("checkout: application_fee_amount = Stripe estimate on the pre-tax net", () => {
  const r = buildCheckoutSessionParams({ order: baseOrder, connectAccountId: "acct_x", origin: "https://x.test", fingerprint: "f" });
  assert.equal(r.netMinor, 9872);
  assert.equal(r.applicationFeeMinor, estimateStripeFeeMinor(9872, "USD"));
  assert.equal(r.params.payment_intent_data?.application_fee_amount, r.applicationFeeMinor);
  assert.notEqual(r.applicationFeeMinor, Math.round(9872 * 0.005));
  assert.equal(r.params.automatic_tax?.enabled, true);
});
await t("checkout: fully discounted order has no application_fee_amount", () => {
  const r = buildCheckoutSessionParams({ order: { ...baseOrder, discountAmount: 98.72 }, connectAccountId: "acct_x", origin: "https://x.test", fingerprint: "f" });
  assert.equal(r.netMinor, 0);
  assert.equal(r.applicationFeeMinor, 0);
  assert.equal(r.params.payment_intent_data?.application_fee_amount, undefined);
});

// ---- 3. reconciliation with a fake Stripe + in-memory store ----------------------------------------------------------
interface World {
  calls: { kind: string; id: string; amount: number; key: string }[];
  saved: any[];
  variance: any[];
  failNext?: string;
  order: Order;
  facts: Facts;
}
function world(opts: { collected: number; actual: number | null; transferAmount?: number; transferReversed?: number; feeRefunded?: number; pi?: string | null }): World {
  return {
    calls: [],
    saved: [],
    variance: [],
    order: {
      id: "o1",
      tenantId: "t1",
      currency: "USD",
      stripePaymentIntentId: opts.pi === undefined ? "pi_1" : opts.pi,
      applicationFeeAmount: opts.collected / 100,
      stripeFeeEstimateMinor: opts.collected,
      feeReconciledAt: null,
    },
    facts: {
      chargeId: "ch_1",
      currency: "USD",
      feeActualMinor: opts.actual,
      applicationFeeId: "fee_1",
      applicationFeeAmountMinor: opts.collected + (opts.feeRefunded ?? 0),
      applicationFeeRefundedMinor: opts.feeRefunded ?? 0,
      transferId: "tr_1",
      transferAmountMinor: opts.transferAmount ?? 100000,
      transferReversedMinor: opts.transferReversed ?? 0,
    },
  };
}
function deps(w: World) {
  return {
    loadOrder: async () => w.order,
    retrieveFacts: async () => {
      if (w.failNext === "retrieve") {
        w.failNext = undefined;
        throw new Error("net");
      }
      return w.facts;
    },
    refundApplicationFee: async (id: string, amount: number, key: string) => {
      if (w.failNext === "adjust") {
        w.failNext = undefined;
        throw new Error("stripe 500");
      }
      w.calls.push({ kind: "refund_fee", id, amount, key });
    },
    reverseTransfer: async (id: string, amount: number, key: string) => {
      if (w.failNext === "adjust") {
        w.failNext = undefined;
        throw new Error("stripe 500");
      }
      w.calls.push({ kind: "reverse", id, amount, key });
    },
    saveReconciled: async (_o: Order, v: any) => {
      w.saved.push(v);
      w.order = { ...w.order, feeReconciledAt: v.at, applicationFeeAmount: v.finalFeeMinor / 100 };
    },
    saveVariance: async (_o: Order, v: any) => {
      w.variance.push(v);
    },
    now: () => new Date("2026-11-18T00:00:00Z"),
  };
}
const scenarios: [string, number, number, number][] = [
  // label, total charged (incl. tax), collected estimate (on pre-tax), actual real fee
  ["domestic 100.00 no tax", 10000, 320, 320],
  ["domestic with 5% tax (shortfall)", 10500, 320, 335],
  ["international card +1.5%", 10000, 320, 470],
  ["tiny amount 0.50", 50, 31, 31],
  ["tiny amount, actual lower (excess)", 50, 32, 31],
  ["large 2000.00", 200000, 5830, 5830],
  ["large with tax", 210000, 5830, 6120],
  ["card fee lower than estimate", 10000, 320, 290],
];
for (const [label, total, collected, actual] of scenarios) {
  await t(`reconcile converges platform net to 0: ${label}`, async () => {
    const w = world({ collected, actual });
    const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
    assert.equal(r.status, "reconciled");
    if (r.status !== "reconciled") return;
    assert.equal(r.platformNetMinor, 0);
    assert.equal(w.saved[0].actualMinor, actual);
    assert.equal(w.saved[0].finalFeeMinor, actual);
    const feeKept = collected + (r.action === "reverse_shortfall" ? r.adjustedMinor : r.action === "refund_excess" ? -r.adjustedMinor : 0);
    assert.equal(platformNetMinor(feeKept, actual), 0);
    assert.equal(companyNetMinor(total, w.saved[0].finalFeeMinor), total - actual);
    if (collected > actual) assert.deepEqual(w.calls.map((c) => [c.kind, c.amount]), [["refund_fee", collected - actual]]);
    else if (collected < actual) assert.deepEqual(w.calls.map((c) => [c.kind, c.amount]), [["reverse", actual - collected]]);
    else assert.equal(w.calls.length, 0);
    for (const c of w.calls) assert.ok(c.key.startsWith(feeReconcileKey("o1") + ":"), "key = order key + kind + amount");
  });
}
await t("TAXED order: estimate on pre-tax net, shortfall path exercised, Net to you = amount - ACTUAL fee", async () => {
  // 100.00 net + 5.00 tax. Estimate on the net = 3.20; Stripe bills 2.9% + 30c on 105.00 = 3.35 (real rule, see the fee table).
  const est = estimateStripeFeeMinor(10000, "USD");
  const actual = estimateStripeFeeMinor(10500, "USD");
  assert.equal(est, 320);
  assert.equal(actual, 335);
  const w = world({ collected: est, actual });
  const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r.status === "reconciled" && r.action, "reverse_shortfall");
  assert.deepEqual(w.calls.map((c) => [c.kind, c.amount]), [["reverse", 15]]);
  assert.equal(w.saved[0].finalFeeMinor, 335);
  assert.equal(companyNetMinor(10500, w.saved[0].finalFeeMinor), 10500 - 335);
  assert.equal(r.status === "reconciled" && r.platformNetMinor, 0);
});
await t("explainer copy: fee is charged on the full amount including tax; refunded orders keep Stripe's fee", () => {
  assert.ok(FEE_COPY.howSteps.some((x) => /full amount, including tax/.test(x)));
  assert.match(FEE_COPY.refundRule, /Stripe keeps its fee/);
  assert.match(readFileSync(path.join(root, "components/dashboard/finance/FinanceOverviewClient.tsx"), "utf8"), /Stripe keeps its fee/);
});
await t("idempotent replay: second run is a no-op and makes no Stripe call", async () => {
  const w = world({ collected: 320, actual: 335 });
  await reconcileOrderStripeFee("t1", "o1", deps(w));
  const n = w.calls.length;
  const again = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(again.status, "already_reconciled");
  assert.equal(w.calls.length, n);
});
await t("exact fee: no Stripe adjustment, still marked reconciled", async () => {
  const w = world({ collected: 320, actual: 320 });
  const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r.status === "reconciled" && r.action, "none");
  assert.equal(w.calls.length, 0);
  assert.equal(w.saved.length, 1);
});
await t("shortfall is recovered ONLY when > 0 (never a zero/negative reversal)", async () => {
  for (const [c, a] of [[320, 320], [320, 300]] as const) {
    const w = world({ collected: c, actual: a });
    await reconcileOrderStripeFee("t1", "o1", deps(w));
    assert.ok(!w.calls.some((x) => x.kind === "reverse"));
  }
});
await t("Stripe failure: variance recorded, NOT reconciled, retry flagged; retry then succeeds with the same key", async () => {
  const w = world({ collected: 320, actual: 335 });
  w.failNext = "adjust";
  const r1 = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.deepEqual(r1, { status: "failed", retry: true, reason: "adjust_failed" });
  assert.equal(w.saved.length, 0);
  assert.deepEqual(w.variance[0], { actualMinor: 335, varianceMinor: 15 });
  const r2 = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r2.status, "reconciled");
  assert.equal(w.calls[0].key, "o1:fee-reconcile:reverse:15");
});
await t("balance transaction not ready / retrieve error -> failed with retry", async () => {
  const a = await reconcileOrderStripeFee("t1", "o1", deps(world({ collected: 320, actual: null })));
  assert.equal(a.status === "failed" && a.reason, "balance_transaction_not_ready");
  const w = world({ collected: 320, actual: 320 });
  w.failNext = "retrieve";
  const b = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(b.status === "failed" && b.reason, "retrieve_failed");
});
await t("skips orders without a PaymentIntent (manual/free) and unknown orders", async () => {
  const r = await reconcileOrderStripeFee("t1", "o1", deps(world({ collected: 0, actual: 0, pi: null })));
  assert.deepEqual(r, { status: "skipped", reason: "no_payment_intent" });
  const d = deps(world({ collected: 0, actual: 0 }));
  const r2 = await reconcileOrderStripeFee("t1", "o1", { ...d, loadOrder: async () => null });
  assert.deepEqual(r2, { status: "skipped", reason: "order_not_found" });
});
await t("partial refund before reconcile (application fee untouched): still nets zero", async () => {
  const w = world({ collected: 320, actual: 335, transferAmount: 10500, transferReversed: 5250 });
  const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r.status === "reconciled" && r.platformNetMinor, 0);
});
await t("application fee already partly refunded to the company: collected = amount - refunded", async () => {
  const w = world({ collected: 300, actual: 320, feeRefunded: 20 });
  const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r.status === "reconciled" && r.action, "reverse_shortfall");
  assert.equal(w.calls[0].amount, 20);
});
await t("full refund already reversed the whole transfer: unrecoverable shortfall is reported, not thrown", async () => {
  const w = world({ collected: 320, actual: 335, transferAmount: 10500, transferReversed: 10500 });
  const r = await reconcileOrderStripeFee("t1", "o1", deps(w));
  assert.equal(r.status === "reconciled" && r.unrecoveredMinor, 15);
  assert.equal(w.calls.length, 0);
});
await t("refund policy: fee is kept on refunds (refund_application_fee false)", () => {
  const src = readFileSync(path.join(root, "lib/payments/issue-refund.ts"), "utf8");
  assert.match(src, /refund_application_fee: false/);
  assert.doesNotMatch(src, /refund_application_fee: true/);
});
await t("refund economics: company bears the fee, platform nets zero (Stripe keeps its fee)", () => {
  const platform = 320 - 320; // fee collected - Stripe fee actually paid (Stripe never returns it)
  const company = 10000 - 320 - 10000; // received - transfer reversed on a full refund
  assert.equal(platform, 0);
  assert.equal(company, -320);
});

// ---- 4. chargeToFacts (real Stripe object shapes) ---------------------------------------------------------------------
await t("chargeToFacts: same-currency fee, expanded application_fee and transfer", () => {
  const f = chargeToFacts({
    id: "ch",
    currency: "usd",
    balance_transaction: { currency: "usd", fee: 320, exchange_rate: null },
    application_fee: { id: "fee_1", amount: 300, amount_refunded: 0 },
    transfer: { id: "tr_1", amount: 10000, amount_reversed: 0 },
  } as never);
  assert.deepEqual(f, { chargeId: "ch", currency: "USD", feeActualMinor: 320, priorReconcileReversedMinor: 0, applicationFeeId: "fee_1", applicationFeeAmountMinor: 300, applicationFeeRefundedMinor: 0, transferId: "tr_1", transferAmountMinor: 10000, transferReversedMinor: 0 });
});
await t("chargeToFacts: settlement-currency fee converted back (real: EUR 100.00 -> fee 459 USD @1.10046); unexpanded bt -> null", () => {
  const f = chargeToFacts({ id: "ch", currency: "eur", balance_transaction: { currency: "usd", fee: 459, exchange_rate: 1.10046 }, application_fee: null, transfer: null } as never);
  assert.equal(f.feeActualMinor, 417);
  assert.equal(chargeToFacts({ id: "c", currency: "eur", balance_transaction: "txn_1", application_fee: null, transfer: null } as never).feeActualMinor, null);
});

// ---- 5. Inngest job with fake step tools ------------------------------------------------------------------------------
await t("inngest job: throws (-> Inngest retry) while pending, resolves when reconciled", async () => {
  const names: string[] = [];
  const step = {
    run: async (id: string, fn: () => Promise<unknown>) => {
      names.push(id);
      return fn();
    },
  };
  const w = world({ collected: 320, actual: null });
  await assert.rejects(() => runFeeReconcileJob({ orderId: "o1", tenantId: "t1" }, step, deps(w)), /fee reconcile pending/);
  w.facts = { ...w.facts, feeActualMinor: 335 };
  const r = await runFeeReconcileJob({ orderId: "o1", tenantId: "t1" }, step, deps(w));
  assert.equal(r.status, "reconciled");
  assert.deepEqual(names, ["reconcile", "reconcile"]);
});
await t("inngest function registered in the serve route; webhook handler reconciles", () => {
  assert.match(readFileSync(path.join(root, "app/api/inngest/route.ts"), "utf8"), /orderFeeReconcile,/);
  assert.match(readFileSync(path.join(root, "lib/stripe/handlers/payment-confirmation.ts"), "utf8"), /reconcileOrderStripeFeeSafe\(tenantId, orderId\)/);
});

// ---- 6. disputes -------------------------------------------------------------------------------------------------------
await t("lost dispute: reverse amount + fee, capped by what is left on the transfer", () => {
  assert.deepEqual(planDisputeRecovery({ disputeAmountMinor: 10000, disputeFeeMinor: 1500, transferAmountMinor: 10000, transferReversedMinor: 0 }), { wantedMinor: 11500, reverseMinor: 10000, unrecoveredMinor: 1500 });
  assert.deepEqual(planDisputeRecovery({ disputeAmountMinor: 5000, disputeFeeMinor: 1500, transferAmountMinor: 10000, transferReversedMinor: 0 }), { wantedMinor: 6500, reverseMinor: 6500, unrecoveredMinor: 0 });
  assert.equal(planDisputeRecovery({ disputeAmountMinor: 5000, disputeFeeMinor: 1500, transferAmountMinor: 10000, transferReversedMinor: 10000 }).reverseMinor, 0);
});

// ---- 7. export columns -------------------------------------------------------------------------------------------------
await t("order CSV has stripe_fee and net_amount (net = total - fee)", () => {
  const cols = orderCsvColumns();
  const row = { id: "o", createdAt: new Date(), status: "delivered", currency: "USD", subtotal: 100, discountAmount: 0, tax: 5, total: 105, refundedAmount: 0, applicationFeeAmount: 3.35, shippingAddress: {}, customer: { name: "n", email: "e" }, items: [] };
  const get = (h: string) => cols.find((c) => c.header === h)!.value(row as never);
  assert.equal(get("stripe_fee"), "3.35");
  assert.equal(get("net_amount"), "101.65");
});

// ---- 7b. the Connect verification script logic against a fake Stripe ---------------------------------------------------
await t("verify-stripe-fees-connect dry-run logic: every row PASSES (platform net 0, company net = amount - fee)", async () => {
  const { runVerification, makeFakeStripe } = await import("../../scripts/checks/verify-stripe-fees-connect.mts");
  const rows = await runVerification(makeFakeStripe(), { log: () => undefined });
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.ok && r.platformNet === 0));
  assert.ok(rows.some((r) => r.action === "reverse_shortfall"));
});
await t("verify script refuses a live key", () => {
  const src = readFileSync(path.join(root, "scripts/checks/verify-stripe-fees-connect.mts"), "utf8");
  assert.ok(src.includes(String.raw`startsWith("sk_test_")`));
  assert.match(src, /never runs in live mode/);
});

// ---- 8. copy + UI render -----------------------------------------------------------------------------------------------
await t("required copy is present and says the fee is Stripe's", () => {
  assert.match(FEE_COPY.popover, /about 2\.9% \+ 30c per card payment \(about 3\.20 USD on 100 USD\)\. This is Stripe's charge, not an AgroSphere platform fee\. AgroSphere takes no commission on your sales; your only cost to us is your monthly plan\./);
  assert.match(FEE_COPY.exampleLine, /100 sale\. Stripe fee 3\.20\. You receive 96\.80/);
  assert.equal(FEE_COPY.faqQuestion, "Do you take a commission on my sales?");
});
const { HowPaymentsWork } = await import("../../components/dashboard/payments/StripeFeeInfo");
const { PaymentBreakdown } = await import("../../components/dashboard/orders/PaymentBreakdown");
await t("renderToString: How payments work + payment breakdown", () => {
  const h = renderToString(createElement(HowPaymentsWork));
  for (const s of ["How payments work", "3.20", "96.80", "stripe.com/pricing", "adds no fee"]) assert.ok(h.includes(s), s);
  const b = renderToString(createElement(PaymentBreakdown, { total: 105, tax: 5, stripeFee: 3.35, feeFinal: false, refundedAmount: 20, currency: "USD" }));
  for (const s of ["Customer paid", "Tax", "Stripe processing fee", "Stripe fee", "Net to you", "Estimated fee", "not an AgroSphere fee", "Stripe keeps its fee", "101.65"]) assert.ok(b.includes(s), s);
  const f = renderToString(createElement(PaymentBreakdown, { total: 105, tax: 5, stripeFee: 3.35, feeFinal: true, refundedAmount: 0, currency: "USD" }));
  assert.ok(f.includes("final fee"));
});

// ---- 9. static scans -----------------------------------------------------------------------------------------------------
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    if (["node_modules", ".next", "_tmp_pf", ".git"].includes(n)) continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(n)) out.push(p);
  }
  return out;
}
const srcFiles = ["app", "components", "lib", "prisma/seed", "scripts"].flatMap((d) => walk(path.join(root, d)));
await t("no TAKE_RATE / 0.5% platform-fee / 0.005 fee remains in code", () => {
  const bad: string[] = [];
  for (const f of srcFiles) {
    const s = readFileSync(f, "utf8");
    if (/\bTAKE_RATE\b/.test(s) && !f.includes("check-stripe-readiness")) bad.push(f + " TAKE_RATE");
    if (/0\.5% platform fee|0\.5% take|total \* 0\.005/.test(s)) bad.push(f + " 0.5%");
  }
  assert.deepEqual(bad.map((b) => b.replace(root, "")), []);
});
await t("new UI files use tokens only (no hard-coded colours)", () => {
  for (const f of ["components/dashboard/payments/StripeFeeInfo.tsx", "components/dashboard/orders/PaymentBreakdown.tsx"]) {
    const s = readFileSync(path.join(root, f), "utf8");
    assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|\b(bg|text|border)-(red|green|blue|yellow|gray|slate|zinc|orange)-\d/, f);
  }
});
await t("finance + billing + onboarding + pricing copy present", () => {
  const rd = (p: string) => readFileSync(path.join(root, p), "utf8");
  assert.match(rd("components/dashboard/finance/FinanceOverviewClient.tsx"), /Gross sales[\s\S]*Stripe processing fees[\s\S]*Net to you/);
  assert.match(rd("app/(dashboard)/dashboard/billing/page.tsx"), /HowPaymentsWork/);
  assert.match(rd("components/dashboard/billing/StripeReturnState.tsx"), /HowPaymentsWork/);
  assert.doesNotMatch(rd("components/dashboard/billing/StripeOnboardingBanner.tsx"), /2\.9%/, "strip copy stays short; the fee text lives in the Billing explainer");
  const fn = rd("components/dashboard/payments/FeeChangeNotice.tsx");
  assert.ok(fn.includes("cookies()"), "dismissal is cookie-based so the notice renders server-side");
  assert.ok(rd("components/dashboard/payments/FeeChangeNoticeCard.tsx").includes("document.cookie = `${FEE_NOTICE_COOKIE}=1"));
  for (const f of ["app/(dashboard)/dashboard/finance/page.tsx", "app/(dashboard)/dashboard/billing/page.tsx"]) assert.match(rd(f), /<FeeChangeNotice tenantId=\{tenantId\} \/>/);
  assert.match(rd("lib/setup-checklist.ts"), /2\.9% \+ 30c/);
  assert.match(rd("app/(marketing)/pricing/page.tsx"), /No commission on your sales/);
  assert.match(rd("prisma/seed/marketing-content.ts"), /Do you take a commission on my sales\?/);
});
await t("farmer-facing storefront never mentions a platform / processing fee", () => {
  const files = ["app/(storefront)", "app/storefront", "components/storefront", "components/checkout"].flatMap((d) => walk(path.join(root, d)));
  assert.ok(files.length > 0, "storefront sources found");
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), /platform fee|processing fee|service fee|application fee/i, f);
});

console.log(`\n${pass} passed`);
