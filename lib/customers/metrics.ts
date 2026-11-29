// Customer figures derived in INTEGER minor units (never float division of major units).
import { fromMinor, toMinor } from "@/lib/orders/money";

/** Average order value in minor units, rounded to the nearest minor unit; 0 when there are no orders. */
export function averageOrderMinor(totalSpend: number, orderCount: number, currency: string): number {
  if (!Number.isFinite(orderCount) || orderCount <= 0) return 0;
  return Math.round(toMinor(totalSpend, currency) / orderCount);
}

/** Sum of order totals in minor units for the orders of one currency. */
export function ordersTotalMinor(orders: readonly { total: number; currency: string }[], currency: string): number {
  return orders.reduce((s, o) => (o.currency === currency ? s + toMinor(o.total, currency) : s), 0);
}

export { fromMinor };
