// Display money for orders: every figure the dashboard shows (line totals, order total, refunded, refundable, net) is
// derived from INTEGER minor units, never from float arithmetic on major units (0.1 + 0.2 style drift). The API hands
// the UI major-unit numbers (Prisma Decimal -> Number); these helpers convert to minor units, add there, and convert back.
import { fromMinorUnits, toMinorUnits } from "@/lib/checkout/take-rate";

/** Major -> integer minor units. Unsupported (three-decimal) currencies fall back to 2 decimals rather than throwing in a render. */
export function toMinor(amount: number, currency: string): number {
  if (!Number.isFinite(amount)) return 0;
  try {
    return toMinorUnits(amount, currency);
  } catch {
    return Math.round(amount * 100);
  }
}

export function fromMinor(minor: number, currency: string): number {
  try {
    return fromMinorUnits(minor, currency);
  } catch {
    return minor / 100;
  }
}

export function sumMinor(amounts: readonly number[], currency: string): number {
  return amounts.reduce((s, a) => s + toMinor(a, currency), 0);
}

/** Line total = unit price x quantity in minor units (a float multiply of 19.99 x 3 is 59.97000000000001). */
export function lineTotalMinor(unitPrice: number, quantity: number, currency: string): number {
  return toMinor(unitPrice, currency) * quantity;
}

export function formatMinor(minor: number, currency: string): string {
  const major = fromMinor(minor, currency);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

/** Format a major-unit amount via its minor-unit form, so what is shown is exactly the integer figure. */
export function formatMoney(amount: number, currency: string): string {
  return formatMinor(toMinor(amount, currency), currency);
}

/** What is still refundable, in minor units (never negative). */
export function refundableMinor(total: number, refunded: number, currency: string): number {
  return Math.max(0, toMinor(total, currency) - toMinor(refunded, currency));
}

export interface OrderMoneyInput {
  currency: string;
  subtotal: number;
  discountAmount?: number;
  tax: number;
  total: number;
  refundedAmount: number;
  stripeFee?: number;
  lines: { price: number; quantity: number }[];
}

/**
 * The reconciliation the detail page relies on, all in integer minor units: line items add up to the subtotal, and
 * subtotal - discount + tax equals the total. `consistent` is false when the stored figures disagree (shown to the
 * owner rather than hidden), e.g. an order created before discounts were stored.
 */
export function orderMoneyMinor(o: OrderMoneyInput) {
  const c = o.currency;
  const linesMinor = o.lines.reduce((s, l) => s + lineTotalMinor(l.price, l.quantity, c), 0);
  const subtotalMinor = toMinor(o.subtotal, c);
  const discountMinor = toMinor(o.discountAmount ?? 0, c);
  const taxMinor = toMinor(o.tax, c);
  const totalMinor = toMinor(o.total, c);
  const refundedMinor = toMinor(o.refundedAmount, c);
  return {
    linesMinor,
    subtotalMinor,
    discountMinor,
    taxMinor,
    totalMinor,
    refundedMinor,
    remainingMinor: Math.max(0, totalMinor - refundedMinor),
    netToYouMinor: totalMinor - toMinor(o.stripeFee ?? 0, c),
    expectedTotalMinor: subtotalMinor - discountMinor + taxMinor,
    consistent: subtotalMinor - discountMinor + taxMinor === totalMinor,
  };
}
