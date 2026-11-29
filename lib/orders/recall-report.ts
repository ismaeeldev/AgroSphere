import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";
import { localDateKey } from "@/lib/tz";
import { shippingAddressLines } from "./invoice-pdf";

// F-1001: recall report - every order line that received a given lot number (exact, case-insensitive), with the buyer and delivery details
// needed to contact them. Includes refunded/cancelled-after-payment orders so the tenant sees who may still hold the product.
export const RECALL_MAX_ROWS = 20_000;
export const LOT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._\-\/#]{0,59}$/;

export interface RecallRow { date: Date; orderId: string; status: string; product: string; quantity: number; lot: string; buyerName: string; buyerEmail: string; address: string; buyerId?: string }

export async function readRecall(tenantId: string, lot: string): Promise<{ rows: RecallRow[]; truncated: boolean }> {
  const items = await withTenantContext(tenantId, (tx) =>
    tx.orderItem.findMany({
      where: { lotNumber: { equals: lot, mode: "insensitive" }, order: { tenantId, status: { notIn: ["pending", "payment_failed"] } } },
      orderBy: [{ order: { createdAt: "asc" } }, { id: "asc" }],
      take: RECALL_MAX_ROWS + 1,
      select: { name: true, quantity: true, lotNumber: true, order: { select: { id: true, createdAt: true, status: true, shippingAddress: true, customer: { select: { id: true, name: true, email: true } } } } },
    })
  );
  const rows = items.slice(0, RECALL_MAX_ROWS).map((i) => ({
    date: i.order.createdAt, orderId: i.order.id, status: i.order.status, product: i.name, quantity: i.quantity, lot: i.lotNumber ?? "",
    buyerName: i.order.customer?.name ?? "", buyerEmail: i.order.customer?.email ?? "", buyerId: i.order.customer?.id, address: shippingAddressLines(i.order.shippingAddress).join(", "),
  }));
  return { rows, truncated: items.length > RECALL_MAX_ROWS };
}

export function recallColumns(timezone: string, notifiedIds: ReadonlySet<string> = new Set()): CsvColumn<RecallRow>[] {
  return [
    { header: "Date", value: (r) => localDateKey(r.date, timezone) },
    { header: "Order", value: (r) => r.orderId },
    { header: "Order status", value: (r) => r.status },
    { header: "Product", value: (r) => r.product },
    { header: "Lot / batch", value: (r) => r.lot },
    { header: "Quantity", value: (r) => r.quantity },
    { header: "Buyer", value: (r) => r.buyerName },
    { header: "Buyer email", value: (r) => r.buyerEmail },
    { header: "Delivery address", value: (r) => r.address },
    { header: "Notice sent", value: (r) => (r.buyerId && notifiedIds.has(r.buyerId) ? "yes" : "no") },
  ];
}
export function recallCsv(rows: RecallRow[], timezone: string, notifiedIds?: ReadonlySet<string>): string {
  const cols = recallColumns(timezone, notifiedIds);
  return csvStreamHeader(cols) + rows.map((r) => csvStreamRow(r, cols)).join("");
}
