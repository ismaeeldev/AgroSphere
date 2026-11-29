import type { OrderStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";
import { localDateKey } from "@/lib/tz";

// F-1377: restricted-use sales register - one row per restricted-use order line sold (date, order, product, SKU, lot, quantity, buyer,
// applicator licence). Built from the order snapshots (name, lot) so later catalogue edits never rewrite history. Only orders that were
// actually paid count; pending, failed-payment and cancelled-unpaid orders are not sales.
export const REGISTER_MAX_ROWS = 50_000;
const SOLD_STATUSES: OrderStatus[] = ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered", "refunded", "disputed"];

export interface RegisterRow {
  date: Date;
  orderId: string;
  orderStatus: string;
  product: string;
  sku: string | null;
  lot: string | null;
  quantity: number;
  buyerName: string;
  buyerEmail: string;
  licence: string | null;
}

export async function readRestrictedRegister(tenantId: string, from: Date, to: Date): Promise<{ rows: RegisterRow[]; truncated: boolean }> {
  const items = await withTenantContext(tenantId, (tx) =>
    tx.orderItem.findMany({
      where: {
        // F-1317: the class AS SOLD (snapshot); older lines without a snapshot fall back to the product's current class.
        OR: [{ regulatoryClass: "restricted_use" }, { regulatoryClass: null, product: { regulatoryClass: "restricted_use" } }],
        order: { tenantId, createdAt: { gte: from, lt: to }, status: { in: SOLD_STATUSES } },
      },
      orderBy: [{ order: { createdAt: "asc" } }, { id: "asc" }],
      take: REGISTER_MAX_ROWS + 1,
      select: {
        name: true, quantity: true, lotNumber: true,
        product: { select: { sku: true } },
        order: { select: { id: true, createdAt: true, status: true, applicatorCredentialRef: true, customer: { select: { name: true, email: true } } } },
      },
    })
  );
  const truncated = items.length > REGISTER_MAX_ROWS;
  const rows = items.slice(0, REGISTER_MAX_ROWS).map((i) => ({
    date: i.order.createdAt, orderId: i.order.id, orderStatus: i.order.status, product: i.name, sku: i.product.sku, lot: i.lotNumber, quantity: i.quantity,
    buyerName: i.order.customer?.name ?? "", buyerEmail: i.order.customer?.email ?? "", licence: i.order.applicatorCredentialRef,
  }));
  return { rows, truncated };
}

export function registerColumns(timezone: string): CsvColumn<RegisterRow>[] {
  return [
    { header: "Date", value: (r) => localDateKey(r.date, timezone) },
    { header: "Order", value: (r) => r.orderId },
    { header: "Order status", value: (r) => r.orderStatus },
    { header: "Product", value: (r) => r.product },
    { header: "SKU", value: (r) => r.sku ?? "" },
    { header: "Lot / batch", value: (r) => r.lot ?? "not recorded" },
    { header: "Quantity", value: (r) => r.quantity },
    { header: "Buyer", value: (r) => r.buyerName },
    { header: "Buyer email", value: (r) => r.buyerEmail },
    { header: "Applicator licence", value: (r) => r.licence ?? "not provided" },
  ];
}

export function registerCsv(rows: RegisterRow[], timezone: string): string {
  const cols = registerColumns(timezone);
  return csvStreamHeader(cols) + rows.map((r) => csvStreamRow(r, cols)).join("");
}
