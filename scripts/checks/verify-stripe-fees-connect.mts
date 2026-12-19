/* eslint-disable @typescript-eslint/no-explicit-any -- loose Stripe fakes */
// REAL Stripe Connect verification of the fee pass-through (docs/STRIPE-FEE-PASSTHROUGH.md). Needs Stripe Connect ENABLED on the TEST
// account (the platform's test account has it disabled today), so the real run is a user step (docs/PENDING-USER-ACTIONS.md).
//
//   npx tsx --env-file=.env.local scripts/checks/verify-stripe-fees-connect.mts --dry-run     proves the script and its logic against fakes (no network)
//   npx tsx --env-file=.env.local scripts/checks/verify-stripe-fees-connect.mts               real run against Stripe TEST mode
//
// What it does (TEST mode only; refuses any key that is not sk_test_):
//   1. creates a TEST connected account (Custom, fully provisioned with Stripe's test data; destination charges behave exactly like Express)
//   2. creates + confirms a destination charge with application_fee_amount = the project's estimate (lib/payments/stripe-fee.ts)
//   3. runs the project's own reconciliation (lib/payments/fee-reconcile.ts) against the REAL charge
//   4. reads the platform balance transaction and the connected account's payment, prints a table
//   5. asserts: platform net == 0 (+-1 cent) and company net == amount - Stripe fee
//   6. cleans up (rejects/deletes the test account)
import Stripe from "stripe";
import { estimateStripeFeeMinor, platformNetMinor } from "../../lib/payments/stripe-fee";
import { chargeToFacts, reconcileOrderStripeFee, type FeeReconcileDeps, type FeeReconcileOrder } from "../../lib/payments/fee-reconcile";

const DRY = process.argv.includes("--dry-run");
const AMOUNTS = [10000, 1234, 200000, 50]; // minor units (USD)

// The tiny slice of the Stripe client this script uses (so a fake can stand in for --dry-run).
export interface StripeLike {
  accounts: {
    create(p: object): Promise<{ id: string }>;
    reject(id: string, p: object): Promise<unknown>;
    del(id: string): Promise<unknown>;
  };
  paymentIntents: {
    create(p: object): Promise<{ id: string; status: string; latest_charge: string | { id: string } | null }>;
    retrieve(id: string): Promise<{ id: string; latest_charge: string | { id: string } | null }>;
  };
  charges: { retrieve(id: string, p?: object, o?: object): Promise<any> };
  applicationFees: { createRefund(id: string, p: object, o?: object): Promise<unknown> };
  transfers: { createReversal(id: string, p: object, o?: object): Promise<unknown> };
}

export interface Row { amount: number; estimate: number; actual: number; action: string; platformNet: number; companyNet: number; expectedCompanyNet: number; ok: boolean }

export async function runVerification(stripe: StripeLike, opts: { log?: (s: string) => void } = {}): Promise<Row[]> {
  const log = opts.log ?? console.log;
  const acct = await stripe.accounts.create({
    type: "custom",
    country: "US",
    email: "fee-verify@example.test",
    business_type: "individual",
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    business_profile: { mcc: "5200", url: "https://example.test" },
    individual: { first_name: "Fee", last_name: "Verify", dob: { day: 1, month: 1, year: 1990 }, ssn_last_4: "0000", email: "fee-verify@example.test", phone: "0000000000", address: { line1: "address_full_match", city: "Schenectady", state: "NY", postal_code: "12345" } },
    external_account: { object: "bank_account", country: "US", currency: "usd", routing_number: "110000000", account_number: "000123456789" },
    tos_acceptance: { date: Math.floor(Date.now() / 1000), ip: "127.0.0.1" },
  });
  log(`created TEST connected account ${acct.id}`);
  const rows: Row[] = [];
  try {
    for (const amount of AMOUNTS) {
      const estimate = estimateStripeFeeMinor(amount, "USD");
      const pi = await stripe.paymentIntents.create({
        amount,
        currency: "usd",
        payment_method: "pm_card_visa",
        confirm: true,
        automatic_payment_methods: { enabled: true, allow_redirects: "never" },
        transfer_data: { destination: acct.id },
        ...(estimate > 0 ? { application_fee_amount: estimate } : {}),
      });
      if (pi.status !== "succeeded") throw new Error(`PaymentIntent ${pi.id} status ${pi.status}`);
      let saved: { actualMinor: number; finalFeeMinor: number } | null = null;
      let action = "none";
      const order: FeeReconcileOrder = { id: `verify_${pi.id}`, tenantId: "verify", currency: "USD", stripePaymentIntentId: pi.id, applicationFeeAmount: estimate / 100, stripeFeeEstimateMinor: estimate, feeReconciledAt: null };
      const deps: FeeReconcileDeps = {
        loadOrder: async () => order,
        retrieveFacts: async (piId) => {
          const p = await stripe.paymentIntents.retrieve(piId);
          const chId = typeof p.latest_charge === "string" ? p.latest_charge : p.latest_charge?.id;
          return chargeToFacts(await stripe.charges.retrieve(chId as string, { expand: ["balance_transaction", "application_fee", "transfer"] }));
        },
        refundApplicationFee: async (id, amt, key, metadata) => { action = "refund_excess"; await stripe.applicationFees.createRefund(id, { amount: amt, metadata }, { idempotencyKey: key }); },
        reverseTransfer: async (id, amt, key, metadata) => { action = "reverse_shortfall"; await stripe.transfers.createReversal(id, { amount: amt, metadata }, { idempotencyKey: key }); },
        saveReconciled: async (_o, v) => { saved = v; },
        saveVariance: async () => undefined,
      };
      const res = await reconcileOrderStripeFee("verify", order.id, deps);
      if (res.status !== "reconciled" || !saved) throw new Error(`reconcile failed: ${JSON.stringify(res)}`);
      // Re-read the settled facts from Stripe (not from our own bookkeeping).
      const chId = typeof pi.latest_charge === "string" ? pi.latest_charge : (pi.latest_charge as { id: string }).id;
      const ch = await stripe.charges.retrieve(chId, { expand: ["balance_transaction", "application_fee", "transfer"] });
      const facts = chargeToFacts(ch);
      const actual = facts.feeActualMinor as number;
      const kept = facts.applicationFeeAmountMinor - facts.applicationFeeRefundedMinor;
      const reversed = facts.transferReversedMinor;
      const platformNet = platformNetMinor(kept + reversed, actual); // fee kept + shortfall pulled back via reversal - Stripe's fee
      // Company: received the transfer, then paid the application fee (net of refunds) and any reversal.
      const companyNet = facts.transferAmountMinor - kept - reversed;
      const expected = amount - actual;
      const ok = Math.abs(platformNet) <= 1 && Math.abs(companyNet - expected) <= 1;
      rows.push({ amount, estimate, actual, action, platformNet, companyNet, expectedCompanyNet: expected, ok });
    }
  } finally {
    try { await stripe.accounts.reject(acct.id, { reason: "other" }); log(`rejected TEST account ${acct.id}`); } catch { try { await stripe.accounts.del(acct.id); log(`deleted TEST account ${acct.id}`); } catch { log(`could not clean up ${acct.id}: remove it in the Stripe test dashboard`); } }
  }
  return rows;
}

export function printTable(rows: Row[], log: (s: string) => void = console.log): void {
  log("amount | estimate | actual | adjust | platform net | company net | expected | ok");
  for (const r of rows) log([r.amount, r.estimate, r.actual, r.action, r.platformNet, r.companyNet, r.expectedCompanyNet, r.ok ? "PASS" : "FAIL"].join(" | "));
}

// ---- a fake Stripe for --dry-run: models a destination charge, Stripe's fee (2.9% + 30c, +1.5% on odd amounts to force both directions) ----
export function makeFakeStripe(): StripeLike {
  const charges = new Map<string, any>();
  let n = 0;
  return {
    accounts: { create: async () => ({ id: "acct_fake" }), reject: async () => ({}), del: async () => ({}) },
    paymentIntents: {
      create: async (p: any) => {
        const id = `pi_fake${++n}`;
        const chId = `ch_fake${n}`;
        const intl = n % 2 === 0; // alternate: domestic / international card
        const fee = Math.round(p.amount * (intl ? 0.044 : 0.029)) + 30;
        charges.set(chId, { id: chId, currency: "usd", balance_transaction: { currency: "usd", fee, exchange_rate: null }, application_fee: p.application_fee_amount ? { id: `fee_fake${n}`, amount: p.application_fee_amount, amount_refunded: 0 } : null, transfer: { id: `tr_fake${n}`, amount: p.amount, amount_reversed: 0 } });
        return { id, status: "succeeded", latest_charge: chId };
      },
      retrieve: async (id: string) => ({ id, latest_charge: `ch_fake${id.replace("pi_fake", "")}` }),
    },
    charges: { retrieve: async (id: string) => charges.get(id) },
    applicationFees: { createRefund: async (id: string, p: any) => { for (const c of charges.values()) if (c.application_fee?.id === id) c.application_fee.amount_refunded += p.amount; return {}; } },
    transfers: { createReversal: async (id: string, p: any) => { for (const c of charges.values()) if (c.transfer.id === id) c.transfer.amount_reversed += p.amount; return {}; } },
  };
}

// Only run when executed directly (the tests import runVerification/makeFakeStripe).
if (import.meta.url === new URL(process.argv[1] ?? "", "file://").href || process.argv[1]?.endsWith("verify-stripe-fees-connect.mts")) {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!DRY && !key.startsWith("sk_test_")) {
    console.error("REFUSING: STRIPE_SECRET_KEY is not a TEST key (sk_test_...). This script never runs in live mode.");
    process.exit(2);
  }
  if (DRY && key.startsWith("sk_live_")) {
    console.error("REFUSING: a live key is loaded; unset it first.");
    process.exit(2);
  }
  try {
    const stripe = DRY ? makeFakeStripe() : (new Stripe(key) as unknown as StripeLike);
    console.log(DRY ? "DRY RUN against a fake Stripe (no network)" : "REAL RUN against Stripe TEST mode");
    const rows = await runVerification(stripe);
    printTable(rows);
    const bad = rows.filter((r) => !r.ok);
    console.log(bad.length === 0 ? "\nALL PASS: platform net == 0 and company net == amount - Stripe fee." : `\n${bad.length} FAILED`);
    process.exit(bad.length === 0 ? 0 : 1);
  } catch (e) {
    const err = e as { type?: string; code?: string; message?: string };
    console.error("FAILED:", err.type ?? "", err.code ?? "", (err.message ?? String(e)).slice(0, 300));
    if (/connect/i.test(err.message ?? "")) console.error("Hint: enable Stripe Connect on the TEST account first (Dashboard > Connect > Get started).");
    process.exit(1);
  }
}
