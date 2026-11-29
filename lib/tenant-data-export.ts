import { withTenantContext } from "@/lib/auth-db";

// F-440: owner-triggered export of the store's own business data (GDPR portability / leaving the platform). One JSON document with
// the catalogue, customers (name + email only, never credentials), orders with their lines, refund credit notes and discount codes.
// Bounded so one request cannot exhaust memory; `truncated` lists any section that hit its cap so the owner knows to use the CSV exports.
export const EXPORT_ROW_CAP = 20000;

export interface TenantDataExport {
  exportedAt: string;
  tenantId: string;
  truncated: string[];
  products: unknown[];
  customers: unknown[];
  orders: unknown[];
  creditNotes: unknown[];
  discounts: unknown[];
}

export async function buildTenantDataExport(tenantId: string, now: Date = new Date()): Promise<TenantDataExport> {
  return withTenantContext(tenantId, async (tx) => {
    const take = EXPORT_ROW_CAP + 1;
    const [products, customers, orders, creditNotes, discounts] = await Promise.all([
      tx.product.findMany({ where: { tenantId }, orderBy: { id: "asc" }, take }),
      tx.user.findMany({ where: { tenantId, roles: { has: "customer" } }, orderBy: { createdAt: "asc" }, take, select: { id: true, name: true, email: true, createdAt: true } }),
      tx.order.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" }, take, include: { items: true } }),
      tx.creditNote.findMany({ where: { tenantId }, orderBy: { number: "asc" }, take }),
      tx.discount.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" }, take }),
    ]);
    const truncated: string[] = [];
    const cap = <T,>(name: string, rows: T[]): T[] => {
      if (rows.length > EXPORT_ROW_CAP) {
        truncated.push(name);
        return rows.slice(0, EXPORT_ROW_CAP);
      }
      return rows;
    };
    return {
      exportedAt: now.toISOString(),
      tenantId,
      products: cap("products", products),
      customers: cap("customers", customers),
      orders: cap("orders", orders),
      creditNotes: cap("creditNotes", creditNotes),
      discounts: cap("discounts", discounts),
      truncated,
    };
  });
}
