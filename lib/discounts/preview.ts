// Client-safe discount money preview, all in INTEGER minor units. Used by the discount dialog ("On a 100.00 order the
// customer saves ...") and reconciled against applyDiscountToLineItems in tests/dashboard/dashboard-commerce-batch3.test.mts.
import { fromMinor, toMinor } from "@/lib/orders/money";
import type { DiscountTypeValue } from "./shared";

/**
 * Amount a code takes off `baseMinor`, in minor units, never more than the base. A percentage is applied with integer
 * arithmetic on basis points (12.35% = 1235 bp) and rounded half up; a fixed amount is capped at the base.
 */
export function discountOffMinor(type: DiscountTypeValue, value: number, baseMinor: number, currency: string): number {
  if (!Number.isFinite(value) || value <= 0 || baseMinor <= 0) return 0;
  if (type === "fixed") return Math.min(baseMinor, toMinor(value, currency));
  const bp = Math.round(Math.min(value, 100) * 100);
  return Math.min(baseMinor, Math.floor((2 * baseMinor * bp + 10_000) / 20_000));
}

export interface DiscountPreview {
  baseMinor: number;
  offMinor: number;
  totalMinor: number;
  /** False when a minimum order value is set and the sample order is below it. */
  meetsMinimum: boolean;
}

/** Sample-order preview. `minimumMinor` null = no minimum. */
export function previewDiscount(type: DiscountTypeValue, value: number | null, baseMinor: number, currency: string, minimumMinor: number | null = null): DiscountPreview {
  const meetsMinimum = minimumMinor === null || baseMinor >= minimumMinor;
  const offMinor = meetsMinimum && value !== null ? discountOffMinor(type, value, baseMinor, currency) : 0;
  return { baseMinor, offMinor, totalMinor: baseMinor - offMinor, meetsMinimum };
}

/** Major-unit value for the API payload from a CurrencyInput minor value. */
export function minorToPayload(minor: number | null, currency: string): number | null {
  return minor === null ? null : fromMinor(minor, currency);
}
