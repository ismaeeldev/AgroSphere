import type { Prisma } from "@prisma/client";
import type { Redis } from "@upstash/redis";
import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";
import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";
import { localDateKey, normalizeTimeZone } from "@/lib/tz";
import { shippingAddressLines } from "./invoice-pdf";

// Module 12.2 (SRS 3.14.2) - order CSV export. Streams with keyset pagination (createdAt desc, id
// desc), EXPORT_BATCH orders per short tenant transaction, so 50k orders never sit in memory at once.

export const EXPORT_MAX_ROWS = 50_000;
export const EXPORT_BATCH = 500;
export const EXPORT_RATE_MAX = 5; // exports ...
export const EXPORT_RATE_WINDOW_SECONDS = 10 * 60; // ... per 10 minutes per tenant+user

export interface ExportRow {
  id: string;
  createdAt: Date;
  status: string;
  currency: string;
  subtotal: Prisma.Decimal | number;
  discountAmount: Prisma.Decimal | number;
  tax: Prisma.Decimal | number;
  total: Prisma.Decimal | number;
  refundedAmount: Prisma.Decimal | number;
  /** Stripe processing fee passed through at cost (Order.applicationFeeAmount). */
  applicationFeeAmount?: Prisma.Decimal | number;
  /** Set once a Stripe payment was captured (A-007: tells a paid cancelled order from one that was never paid). */
  stripePaymentIntentId?: string | null;
  shippingAddress: unknown;
  customer: { name: string; email: string };
  items: { name: string; quantity: number; price: Prisma.Decimal | number }[];
}

const money = (v: Prisma.Decimal | number) => Number(v).toFixed(2);

/**
 * A-007: Order.applicationFeeAmount is the ESTIMATE written when checkout starts, so a pending / payment_failed / never-paid cancelled order
 * still carries a fee although nothing was charged. The fee and net columns describe money that moved, so they are 0.00 for those rows
 * (same rule as Finance's feeBearingPredicate: captured payments incl. refunded and disputed; Stripe keeps its fee on a refund). A paid-then-
 * cancelled order has a PaymentIntent; off-platform / free orders have no fee, so net = total for them.
 */
const PAID_STATUSES = new Set(["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered", "refunded", "disputed"]);
export function paymentCaptured(r: Pick<ExportRow, "status" | "stripePaymentIntentId">): boolean {
  return PAID_STATUSES.has(r.status) || (r.status === "cancelled" && !!r.stripePaymentIntentId);
}
const feeOf = (r: ExportRow) => (paymentCaptured(r) ? Number(r.applicationFeeAmount ?? 0) : 0);

// Exact SRS 3.14.2 field list (+ currency/discount/refunded so totals reconcile).
/** `timezone` = the tenant's IANA zone: the Date column is the local wall-clock time (UTC ISO when omitted). */
export function orderCsvColumns(timezone?: string): readonly CsvColumn<ExportRow>[] {
  const tz = normalizeTimeZone(timezone);
  return [
  { header: "Order ID", value: (r) => r.id },
  { header: "Date", value: (r) => (tz === "UTC" ? r.createdAt.toISOString() : localDateTime(r.createdAt, tz)) },
  { header: "Customer name", value: (r) => r.customer.name },
  { header: "Customer email", value: (r) => r.customer.email },
  { header: "Line items", value: (r) => r.items.map((i) => `${i.name} x${i.quantity} @ ${money(i.price)}`).join(" | ") },
  { header: "Currency", value: (r) => r.currency },
  { header: "Subtotal", value: (r) => money(r.subtotal) },
  { header: "Discount", value: (r) => money(r.discountAmount) },
  { header: "Tax", value: (r) => money(r.tax) },
  { header: "Total", value: (r) => money(r.total) },
  { header: "Refunded", value: (r) => money(r.refundedAmount) },
  // Stripe fee pass-through: Stripe's processing fee (not an AgroSphere fee) and what the company receives.
  { header: "stripe_fee", value: (r) => money(feeOf(r)) },
  { header: "net_amount", value: (r) => (paymentCaptured(r) ? money(Number(r.total) - feeOf(r)) : money(0)) },
  { header: "Status", value: (r) => r.status },
  { header: "Shipping address", value: (r) => shippingAddressLines(r.shippingAddress).join(", ") },
  ];
}
export const ORDER_CSV_COLUMNS = orderCsvColumns();

function localDateTime(at: Date, tz: string): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at);
  return `${localDateKey(at, tz)} ${time} ${tz}`;
}

export async function countOrdersForExport(tenantId: string, where: Prisma.OrderWhereInput): Promise<number> {
  return withTenantContext(tenantId, (tx) => tx.order.count({ where }));
}

export type BatchFetcher = (
  tenantId: string,
  where: Prisma.OrderWhereInput,
  after: { createdAt: Date; id: string } | null,
  take: number
) => Promise<ExportRow[]>;

async function fetchOnce(tenantId: string, where: Prisma.OrderWhereInput, after: { createdAt: Date; id: string } | null, take: number): Promise<ExportRow[]> {
  return withTenantContext(tenantId, (tx) =>
    tx.order.findMany({
      where: after
        ? { AND: [where, { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }] }
        : where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true, createdAt: true, status: true, currency: true, subtotal: true, discountAmount: true, tax: true, total: true,
        refundedAmount: true, applicationFeeAmount: true, stripePaymentIntentId: true, shippingAddress: true,
        customer: { select: { name: true, email: true } },
        items: { orderBy: { id: "asc" }, select: { name: true, quantity: true, price: true } },
      },
    })
  );
}

/** One keyset page. A batch is idempotent, so a transient failure (e.g. a slow pooled connection) is retried once. */
export const fetchExportBatch: BatchFetcher = async (tenantId, where, after, take) => {
  try {
    return await fetchOnce(tenantId, where, after, take);
  } catch (err) {
    console.warn("[order-export] batch failed, retrying once:", err instanceof Error ? err.name : "error");
    return fetchOnce(tenantId, where, after, take);
  }
};

/** BOM + header first, then one batch per pull; stops at maxRows and on consumer cancel. */
export function streamOrdersCsv(
  tenantId: string,
  where: Prisma.OrderWhereInput,
  opts: { fetch?: BatchFetcher; batch?: number; maxRows?: number; timezone?: string } = {}
): ReadableStream<Uint8Array> {
  const fetchBatch = opts.fetch ?? fetchExportBatch;
  const batch = opts.batch ?? EXPORT_BATCH;
  const maxRows = opts.maxRows ?? EXPORT_MAX_ROWS;
  const enc = new TextEncoder();
  const columns = orderCsvColumns(opts.timezone);
  let after: { createdAt: Date; id: string } | null = null;
  let sent = 0;
  let started = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!started) {
          started = true;
          controller.enqueue(enc.encode(csvStreamHeader(columns)));
          return;
        }
        const take = Math.min(batch, maxRows - sent);
        const rows = take > 0 ? await fetchBatch(tenantId, where, after, take) : [];
        if (rows.length === 0) return controller.close();
        let chunk = "";
        for (const r of rows) chunk += csvStreamRow(r, columns);
        controller.enqueue(enc.encode(chunk));
        sent += rows.length;
        const last = rows[rows.length - 1];
        after = { createdAt: last.createdAt, id: last.id };
        if (rows.length < take || sent >= maxRows) controller.close();
      },
    },
    { highWaterMark: 1 }
  );
}

/** Fixed-window limiter; a Redis outage fails OPEN (logged) - the 50k cap still bounds each export. */
export async function checkExportRateLimit(tenantId: string, userId: string, client?: Pick<Redis, "incr" | "expire">): Promise<boolean> {
  // Module 14.1: shared limiter (key ratelimit:order-export:{tenantId}:{userId}); onError "open" preserves the outage decision.
  const r = await limit({
    prefix: "ratelimit:order-export",
    key: `${tenantId}:${userId}`,
    limit: EXPORT_RATE_MAX,
    windowSec: EXPORT_RATE_WINDOW_SECONDS,
    onError: "open",
    store: client as unknown as CounterStore | undefined,
    logTag: "order-export",
  });
  return r.success;
}
