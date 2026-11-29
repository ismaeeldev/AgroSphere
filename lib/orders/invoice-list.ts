import type { OrderStatus, Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { pageMeta, type ListParams, type PageMeta, likeLiteral } from "@/lib/dashboard-list-params";
import { localDayBound } from "./list-filters";
import { derivePaymentStatus, type PaymentStatusLabel } from "./transitions";

// Tenant invoice register (/dashboard/invoices). There is no Invoice table: an invoice IS an order that has been paid
// (SRS 3.14.3, Module 12.2), numbered lazily by generateInvoicePdf from the per-tenant TenantInvoiceCounter on the first
// download. So the register lists every INVOICE-ELIGIBLE order - the same predicate generateInvoicePdf enforces
// (status not pending / payment_failed, and not an unpaid cancellation) - with invoiceNumber null until first issued.
// One query path, tenant-scoped through withTenantContext (RLS) AND an explicit tenantId predicate.

export const INVOICE_SORTS = ["invoiceNumber", "createdAt", "total", "tax", "customerName"] as const;
export type InvoiceSort = (typeof INVOICE_SORTS)[number];
export const INVOICE_STATUSES = ["paid", "refunded", "disputed"] as const;
/** Upper bound on reachable rows (page * pageSize); older invoices are reached by narrowing the date range. */
export const INVOICE_LIST_CAP = 10_000;

export interface InvoiceRowDto {
  orderId: string;
  invoiceNumber: number | null;
  createdAt: string;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  refundedAmount: number;
  customerName: string;
  customerEmail: string;
  paymentStatus: PaymentStatusLabel;
}

export type InvoiceFilterResult = { ok: true; where: Prisma.OrderWhereInput } | { ok: false; message: string };

/** "INV-000012", "inv12", "12" -> 12; anything else -> null. */
export function parseInvoiceNumberQuery(q: string): number | null {
  const m = /^(?:inv-?)?0*(\d{1,9})$/i.exec(q.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 2_147_483_647 ? n : null;
}

export function buildInvoiceListWhere(tenantId: string, lp: Pick<ListParams, "q" | "status">, sp: { get(k: string): string | null }, tz = "UTC"): InvoiceFilterResult {
  const and: Prisma.OrderWhereInput[] = [
    { status: { notIn: ["pending", "payment_failed"] as OrderStatus[] } },
    // An order cancelled before it was ever paid never gets an invoice (isUnpaidCancellation), unless one was already issued.
    { NOT: { AND: [{ status: "cancelled" }, { stripePaymentIntentId: null }, { stockDecrementedAt: null }, { invoiceNumber: null }] } },
  ];
  // Mirrors derivePaymentStatus: "Refunded" = status refunded, or a customer self-cancellation of a paid order.
  const refundedPred: Prisma.OrderWhereInput = {
    OR: [{ status: "refunded" }, { AND: [{ status: "cancelled" }, { cancelledBy: "customer" }, { stripePaymentIntentId: { not: null } }] }],
  };
  if (lp.status === "refunded") and.push(refundedPred);
  else if (lp.status === "disputed") and.push({ status: "disputed" });
  else if (lp.status === "paid") and.push({ status: { not: "disputed" } }, { NOT: refundedPred });

  const createdAt: Prisma.DateTimeFilter = {};
  const from = sp.get("from");
  const to = sp.get("to");
  if (from) {
    const d = localDayBound(from, tz, false);
    if (!d) return { ok: false, message: "Invalid 'from' date." };
    createdAt.gte = d;
  }
  if (to) {
    const d = localDayBound(to, tz, true);
    if (!d) return { ok: false, message: "Invalid 'to' date." };
    createdAt.lte = d;
  }
  if (createdAt.gte && createdAt.lte && createdAt.gte > createdAt.lte) return { ok: false, message: "'from' date must be on or before 'to' date." };
  if (createdAt.gte || createdAt.lte) and.push({ createdAt });

  if (lp.q) {
    const or: Prisma.OrderWhereInput[] = [
      { customer: { name: { contains: likeLiteral(lp.q), mode: "insensitive" } } },
      { customer: { email: { contains: likeLiteral(lp.q), mode: "insensitive" } } },
    ];
    const n = parseInvoiceNumberQuery(lp.q);
    if (n !== null) or.push({ invoiceNumber: n });
    const num = lp.q.replace(/^#/, "");
    if (/^[A-Za-z0-9]{4,8}$/.test(num)) or.push({ id: { endsWith: num, mode: "insensitive" } });
    and.push({ OR: or });
  }
  return { ok: true, where: { tenantId, AND: and } };
}

function orderBy(sort: InvoiceSort, dir: "asc" | "desc"): Prisma.OrderOrderByWithRelationInput[] {
  const primary: Prisma.OrderOrderByWithRelationInput =
    sort === "invoiceNumber"
      ? { invoiceNumber: { sort: dir, nulls: "last" } }
      : sort === "total"
        ? { total: dir }
        : sort === "tax"
          ? { tax: dir }
          : sort === "customerName"
            ? { customer: { name: dir } }
            : { createdAt: dir };
  return [primary, { id: "desc" }];
}

export async function listInvoicesPage(
  tenantId: string,
  lp: Pick<ListParams, "page" | "pageSize" | "q" | "status" | "dir"> & { sort: string | null },
  sp: { get(k: string): string | null },
  tz = "UTC"
): Promise<{ ok: true; rows: InvoiceRowDto[]; meta: PageMeta; truncated: boolean } | { ok: false; message: string }> {
  const built = buildInvoiceListWhere(tenantId, lp, sp, tz);
  if (!built.ok) return built;
  const sort: InvoiceSort = (INVOICE_SORTS as readonly string[]).includes(lp.sort ?? "") ? (lp.sort as InvoiceSort) : "createdAt";
  return withTenantContext(tenantId, async (tx) => {
    const matching = await tx.order.count({ where: built.where });
    const total = Math.min(matching, INVOICE_LIST_CAP);
    const meta = pageMeta(total, lp.page, lp.pageSize);
    const rows = await tx.order.findMany({
      where: built.where,
      orderBy: orderBy(sort, lp.dir),
      skip: (meta.page - 1) * meta.pageSize,
      take: meta.pageSize,
      select: {
        id: true,
        invoiceNumber: true,
        createdAt: true,
        currency: true,
        subtotal: true,
        tax: true,
        total: true,
        refundedAmount: true,
        status: true,
        stripePaymentIntentId: true,
        cancelledBy: true,
        stockDecrementedAt: true,
        customer: { select: { name: true, email: true } },
      },
    });
    return {
      ok: true as const,
      meta,
      truncated: matching > INVOICE_LIST_CAP,
      rows: rows.map((o) => ({
        orderId: o.id,
        invoiceNumber: o.invoiceNumber,
        createdAt: o.createdAt.toISOString(),
        currency: o.currency,
        subtotal: Number(o.subtotal),
        tax: Number(o.tax),
        total: Number(o.total),
        refundedAmount: Number(o.refundedAmount),
        customerName: o.customer.name,
        customerEmail: o.customer.email,
        paymentStatus: derivePaymentStatus(o.status, o.stripePaymentIntentId, o.cancelledBy, o.total, o.stockDecrementedAt !== null),
      })),
    };
  });
}
