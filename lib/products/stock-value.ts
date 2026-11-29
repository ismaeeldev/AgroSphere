// Catalog figures shown on the Products list (stock value, price range), all derived in INTEGER minor units so the
// number on screen equals the independent calculation (price x stock summed as integers), never a float drift.
import { toMinor, fromMinor } from "@/lib/orders/money";

export interface PricedStock {
  price: number;
  stock: number;
  currency: string;
}

/** Sum of unit price x stock in minor units for one currency (rows of other currencies are ignored). */
export function stockValueMinor(rows: readonly PricedStock[], currency: string): number {
  let sum = 0;
  for (const r of rows) {
    if (r.currency !== currency) continue;
    if (!Number.isFinite(r.stock) || r.stock < 0) continue;
    sum += toMinor(r.price, currency) * Math.trunc(r.stock);
  }
  return sum;
}

/** Sum of unit prices in minor units (for "average price" style figures). */
export function priceTotalMinor(rows: readonly Pick<PricedStock, "price" | "currency">[], currency: string): number {
  return rows.reduce((s, r) => (r.currency === currency ? s + toMinor(r.price, currency) : s), 0);
}

/** Server returns SUM(ROUND(price*100) * stock) as a digit string ("cents"); convert to the currency's minor units. */
export function centsToMinor(cents: string | number, currency: string): number {
  const n = typeof cents === "string" ? Number(cents) : cents;
  if (!Number.isFinite(n)) return 0;
  return toMinor(n / 100, currency);
}

export { fromMinor };
