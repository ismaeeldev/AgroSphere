// F-414: pure planning for "return items to stock". A refund of shipped/delivered goods never restocks automatically (opened
// agrochemicals must not go back on the shelf), so staff choose, per line, how many sealed units to return. This validates that choice.
export interface RestockItem {
  id: string;
  quantity: number;
  restockedQuantity: number;
}
export interface RestockRequest {
  orderItemId: string;
  quantity: number;
}
export type RestockPlan = { ok: true; lines: RestockRequest[] } | { ok: false; error: string };

/** Order states from which sealed goods can come back (shipped or delivered, then returned/refunded/cancelled). */
export const RESTOCKABLE_ORDER_STATUSES = ["shipped", "delivered", "refunded", "cancelled"] as const;

export function planRestock(items: readonly RestockItem[], requests: readonly RestockRequest[]): RestockPlan {
  if (!Array.isArray(requests) || requests.length === 0) return { ok: false, error: "Choose at least one item to return to stock." };
  if (requests.length > 200) return { ok: false, error: "Too many lines." };
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const lines: RestockRequest[] = [];
  for (const r of requests) {
    if (typeof r?.orderItemId !== "string" || !Number.isInteger(r.quantity) || r.quantity <= 0) {
      return { ok: false, error: "Each quantity must be a whole number of at least 1." };
    }
    if (seen.has(r.orderItemId)) return { ok: false, error: "Each item can appear only once." };
    seen.add(r.orderItemId);
    const item = byId.get(r.orderItemId);
    if (!item) return { ok: false, error: "That item is not part of this order." };
    const remaining = item.quantity - item.restockedQuantity;
    if (r.quantity > remaining) {
      return { ok: false, error: `Only ${remaining} unit${remaining === 1 ? "" : "s"} of this item can still be returned to stock.` };
    }
    lines.push({ orderItemId: r.orderItemId, quantity: r.quantity });
  }
  return { ok: true, lines };
}
