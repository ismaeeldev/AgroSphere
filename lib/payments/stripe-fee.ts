// Stripe fee PASS-THROUGH (product decision 2026-11-18): AgroSphere earns NO take rate on sales and must
// not lose money on payments. With destination charges Stripe always bills its processing fee to the
// PLATFORM balance (docs.stripe.com/connect/destination-charges: "Your platform pays the Stripe fee after the
// application_fee_amount is transferred to your account"), so the platform collects exactly that fee from the
// company through application_fee_amount, at cost, ZERO markup:
//   1. estimate at checkout creation (this file)           -> Order.applicationFeeAmount, stripeFeeEstimateMinor
//   2. reconcile to the ACTUAL balance_transaction.fee      -> lib/payments/fee-reconcile.ts
// platformNet = application fee collected - Stripe fee actual must converge to 0 on every order.
//
// PURE module: no I/O, unit-testable without a Stripe key or a database.

/** Default US standard card pricing, verified against Stripe TEST mode (docs/STRIPE-FEE-PASSTHROUGH.md). */
export const DEFAULT_STRIPE_FEE_PERCENT = 2.9;
/** Fixed part in USD minor units (cents). */
export const DEFAULT_STRIPE_FEE_FIXED_USD_MINOR = 30;

/**
 * Fixed fee per charge by currency, minor units of THAT currency (Stripe's published standard fixed fees).
 * A currency that is not listed has no fixed part in the estimate (percent only); the reconciliation step
 * corrects any difference from the actual fee, so an unlisted currency never mis-bills the company for good.
 */
export const FIXED_FEE_MINOR_BY_CURRENCY: Record<string, number> = {
  USD: 30,
  CAD: 30,
  AUD: 30,
  EUR: 25,
  GBP: 20,
};

export interface StripeFeeOptions {
  /** Percentage, e.g. 2.9 for 2.9%. Default STRIPE_FEE_PERCENT env or 2.9. */
  percent?: number;
  /** Fixed part in the charge currency's minor units. Default: table above (USD 30), env STRIPE_FEE_FIXED_USD_MINOR overrides USD. */
  fixedMinor?: number;
}

function envNumber(name: string): number | undefined {
  const raw = typeof process !== "undefined" ? process.env?.[name] : undefined;
  if (raw == null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Estimated Stripe processing fee for ONE charge, integer minor units.
 *   fee = round(percent% x total) + fixed, capped at the total, never negative.
 * ROUNDING: nearest (half up), NOT ceil. Measured on real Stripe test charges: 0.50 USD -> 1.45 + 30 = 31.45c
 * and Stripe billed 31c; 12.34 USD -> 35.786 + 30 = 65.79c, billed 66c (docs/STRIPE-FEE-PASSTHROUGH.md).
 * A zero/negative total (free order) has no charge and no fee. The cap keeps application_fee_amount within what
 * Stripe accepts ("capped at the total transaction amount").
 */
export function estimateStripeFeeMinor(totalMinor: number, currency: string, opts: StripeFeeOptions = {}): number {
  if (!Number.isFinite(totalMinor) || totalMinor <= 0) return 0;
  const total = Math.round(totalMinor);
  const cur = currency.toUpperCase();
  const percent = opts.percent ?? envNumber("STRIPE_FEE_PERCENT") ?? DEFAULT_STRIPE_FEE_PERCENT;
  const fixed =
    opts.fixedMinor ??
    (cur === "USD" ? (envNumber("STRIPE_FEE_FIXED_USD_MINOR") ?? FIXED_FEE_MINOR_BY_CURRENCY.USD) : (FIXED_FEE_MINOR_BY_CURRENCY[cur] ?? 0));
  // percent is a decimal like 2.9; scale to integers (x1000) so 2.9 x 10000 has no float drift.
  const pctPart = Math.round((total * Math.round(percent * 1000)) / 100000);
  return Math.min(total, Math.max(0, pctPart + Math.round(fixed)));
}

export type FeeReconcileAction =
  | { kind: "none"; amountMinor: 0 }
  | { kind: "refund_excess"; amountMinor: number }
  | { kind: "reverse_shortfall"; amountMinor: number };

/**
 * What to do so the platform nets zero: collected > actual -> refund the excess of the application fee back to
 * the company (application-fee refund API); collected < actual -> recover the shortfall from the company with a
 * transfer reversal on the destination transfer. Equal -> nothing.
 */
export function planFeeReconciliation(collectedMinor: number, actualMinor: number): FeeReconcileAction {
  const diff = Math.round(collectedMinor) - Math.round(actualMinor);
  if (diff > 0) return { kind: "refund_excess", amountMinor: diff };
  if (diff < 0) return { kind: "reverse_shortfall", amountMinor: -diff };
  return { kind: "none", amountMinor: 0 };
}

/** Platform's net on one order: application fee still held - Stripe fee actually paid. Target: 0. */
export function platformNetMinor(collectedMinor: number, actualMinor: number): number {
  return Math.round(collectedMinor) - Math.round(actualMinor);
}

/** What the company receives from one sale: amount charged - Stripe fee. */
export function companyNetMinor(totalMinor: number, stripeFeeMinor: number): number {
  return Math.round(totalMinor) - Math.round(stripeFeeMinor);
}

/** Plain-language worked example used in copy and tests: 100 USD -> fee 3.20, you receive 96.80. */
export const FEE_EXAMPLE = { saleMinor: 10000, feeMinor: 320, netMinor: 9680, currency: "USD" } as const;
