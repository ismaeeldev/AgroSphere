import type { Prisma } from "@prisma/client";
import { Redis } from "@upstash/redis";
import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";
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
  shippingAddress: unknown;
  customer: { name: string; email: string };
  items: { name: string; quantity: number; price: Prisma.Decimal | number }[];
}

const money = (v: Prisma.Decimal | number) => Number(v).toFixed(2);

// Exact SRS 3.14.2 field list (+ currency/discount/refunded so totals reconcile).
export const ORDER_CSV_COLUMNS: readonly CsvColumn<ExportRow>[] = [
  { header: "Order ID", value: (r) => r.id },
  { header: "Date", value: (r) => r.createdAt.toISOString() },
  { header: "Customer name", value: (r) => r.customer.name },
  { header: "Customer email", value: (r) => r.customer.email },
  { header: "Line items", value: (r) => r.items.map((i) => `${i.name} x${i.quantity} @ ${money(i.price)}`).join(" | ") },
  { header: "Currency", value: (r) => r.currency },
  { header: "Subtotal", value: (r) => money(r.subtotal) },
  { header: "Discount", value: (r) => money(r.discountAmount) },
  { header: "Tax", value: (r) => money(r.tax) },
  { header: "Total", value: (r) => money(r.total) },
  { header: "Refunded", value: (r) => money(r.refundedAmount) },
  { header: "Status", value: (r) => r.status },
  { header: "Shipping address", value: (r) => shippingAddressLines(r.shippingAddress).join(", ") },
];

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
        refundedAmount: true, shippingAddress: true,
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
  opts: { fetch?: BatchFetcher; batch?: number; maxRows?: number } = {}
): ReadableStream<Uint8Array> {
  const fetchBatch = opts.fetch ?? fetchExportBatch;
  const batch = opts.batch ?? EXPORT_BATCH;
  const maxRows = opts.maxRows ?? EXPORT_MAX_ROWS;
  const enc = new TextEncoder();
  let after: { createdAt: Date; id: string } | null = null;
  let sent = 0;
  let started = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!started) {
          started = true;
          controller.enqueue(enc.encode(csvStreamHeader(ORDER_CSV_COLUMNS)));
          return;
        }
        const take = Math.min(batch, maxRows - sent);
        const rows = take > 0 ? await fetchBatch(tenantId, where, after, take) : [];
        if (rows.length === 0) return controller.close();
        let chunk = "";
        for (const r of rows) chunk += csvStreamRow(r, ORDER_CSV_COLUMNS);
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

let redis: Redis | null = null;
/** Fixed-window limiter; a Redis outage fails OPEN (logged) - the 50k cap still bounds each export. */
export async function checkExportRateLimit(tenantId: string, userId: string, client?: Pick<Redis, "incr" | "expire">): Promise<boolean> {
  try {
    const r = client ?? (redis ??= new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! }));
    const key = `ratelimit:order-export:${tenantId}:${userId}`;
    const n = await r.incr(key);
    if (n === 1) await r.expire(key, EXPORT_RATE_WINDOW_SECONDS);
    return n <= EXPORT_RATE_MAX;
  } catch (err) {
    console.error("[order-export] rate-limit check failed; allowing request", err);
    return true;
  }
}
