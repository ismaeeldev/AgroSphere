import type { OrderStatus } from "@prisma/client";

// Client-safe half of lib/profile/orders.ts (SF-B audit): OrderHistorySection is a client component and imported canCancel from the
// server file, which pulled prisma/auth-db into the browser bundle and crashed /profile ("PrismaClient is unable to run in this browser").
// Module 10.5 - the farmer's OWN orders. Scoped by (tenantId, customerId) in the query itself
// (plus RLS); uses Order's customerId index.
export type ProfileOrderRow = {
  id: string;
  orderNumber: string;
  createdAt: string;
  itemCount: number;
  total: number;
  refundedAmount: number;
  currency: string;
  status: OrderStatus;
  /** First product on the order, so a delivered order can link to that product's review form. */
  reviewProductId?: string | null;
};

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ["pending", "payment_confirmed"];
export const canCancel = (s: OrderStatus) => CANCELLABLE_STATUSES.includes(s);
export const orderNumberOf = (id: string) => `#${id.slice(-8).toUpperCase()}`;

/** A bundle counts as bundleQuantity (what the customer bought), not as its constituent units. */
export function countOrderItems(items: { quantity: number; bundleId: string | null; bundleQuantity: number | null }[]): number {
  let n = 0;
  const seen = new Set<string>();
  for (const i of items) {
    if (i.bundleId && i.bundleQuantity != null) {
      if (!seen.has(i.bundleId)) { seen.add(i.bundleId); n += i.bundleQuantity; }
    } else n += i.quantity;
  }
  return n;
}


// F-1099: customer order-history filter (status group + order-number search), pure so it is unit-tested.
export const ORDER_FILTER_GROUPS = [
  { value: "all", label: "All orders", statuses: null },
  { value: "open", label: "In progress", statuses: ["pending", "payment_confirmed", "payment_confirmed_oversold", "processing", "shipped"] },
  { value: "delivered", label: "Delivered", statuses: ["delivered"] },
  { value: "closed", label: "Cancelled or refunded", statuses: ["cancelled", "refunded", "payment_failed", "disputed"] },
] as const satisfies readonly { value: string; label: string; statuses: readonly OrderStatus[] | null }[];

export function filterProfileOrders(orders: ProfileOrderRow[], group: string, query: string): ProfileOrderRow[] {
  const g = ORDER_FILTER_GROUPS.find((x) => x.value === group);
  const q = query.trim().replace(/^#/, "").toUpperCase();
  return orders.filter((o) => {
    if (g?.statuses && !(g.statuses as readonly OrderStatus[]).includes(o.status)) return false;
    if (q && !o.orderNumber.replace(/^#/, "").toUpperCase().includes(q)) return false;
    return true;
  });
}
