// F-603: deleting a tenant must not strand customers who have PAID for goods that are not yet delivered, or an open chargeback.
// The platform owner can still delete (e.g. fraud), but must acknowledge it explicitly, and the acknowledgement is audited.
export const OPEN_PAID_ORDER_STATUSES = ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "disputed"] as const;

export const DELETE_REASON_MIN = 5;
export const DELETE_REASON_MAX = 500;

/** Pure: is the delete blocked until the owner acknowledges open paid orders? */
export function deleteBlockedByOpenOrders(openOrders: number, acknowledged: boolean | undefined): boolean {
  return openOrders > 0 && acknowledged !== true;
}

export function openOrdersMessage(n: number): string {
  return `This store has ${n} paid order${n === 1 ? "" : "s"} that ${n === 1 ? "is" : "are"} not delivered yet or under dispute. Deleting it strands those customers. Resolve them first, or tick the acknowledgement to delete anyway.`;
}
