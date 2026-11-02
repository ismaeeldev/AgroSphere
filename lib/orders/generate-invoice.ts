import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { withTimeout } from "@/lib/ai/resilience/timeout";
import { callWithPolicy } from "@/lib/ai/resilience/policies";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";
import {
  destroyAuthenticated,
  signedDeliveryUrl,
  uploadAuthenticated,
  type AuthenticatedUploadResult,
} from "@/lib/cloudinary/signed-delivery";
import { invoiceContentHash, renderInvoicePdf, type InvoiceData } from "./invoice-pdf";

// Module 12.2 (SRS 3.14.3) - THE one invoice code path. The dashboard route and the storefront
// profile route both call generateInvoicePdf; there is no second PDF generator.
//
//  - Tax line = Order.tax (the Stripe Tax amount persisted at payment confirmation, Module 8.4).
//  - Cache: Order.invoicePdfUrl + Order.invoiceContentHash (sha256 of everything the PDF shows).
//    Regenerated ONLY when the hash changes. A stale flag (Order.invoiceStaleAt > invoiceGeneratedAt,
//    set by the refund webhook) whose content did not actually change just clears the flag.
//  - Invoice numbers: per-tenant gap-free sequence (TenantInvoiceCounter), allocated at most once per
//    order under the order's row lock, in the same transaction as the counter bump.
//  - Hard timeout GENERATE_TIMEOUT_MS around render + upload; the PDF is stored as an AUTHENTICATED
//    Cloudinary raw asset and only ever returned as a short-lived signed URL (never persisted).
//  - Access control lives HERE: pass `customerId` to restrict to that customer's own order
//    (storefront), `tenantId` is always applied. A mismatch is indistinguishable from "not found".

export const GENERATE_TIMEOUT_MS = 30_000;
export const SIGNED_URL_TTL_SECONDS = 120;
export const INVOICE_STATUSES_BLOCKED = ["pending", "payment_failed"] as const;

export type InvoiceErrorCode = "not_found" | "not_available" | "timeout" | "storage_failed" | "render_failed";
export class InvoiceError extends Error {
  constructor(
    readonly code: InvoiceErrorCode,
    message: string
  ) {
    super(message);
    this.name = "InvoiceError";
  }
}

export interface InvoiceDeps {
  upload: (buf: Buffer, opts: { folder: string; publicId: string }) => Promise<AuthenticatedUploadResult>;
  sign: (storedUrl: string) => string;
  destroy: (storedUrl: string) => Promise<boolean>;
  render: (d: InvoiceData) => Buffer;
  now: () => Date;
  timeoutMs: number;
}

const defaultDeps: InvoiceDeps = {
  upload: (buf, o) => uploadAuthenticated(buf, { folder: o.folder, publicId: o.publicId, resourceType: "raw" }),
  sign: (u) => signedDeliveryUrl(u, { expiresInSeconds: SIGNED_URL_TTL_SECONDS }),
  destroy: (u) => destroyAuthenticated(u),
  render: renderInvoicePdf,
  now: () => new Date(),
  timeoutMs: GENERATE_TIMEOUT_MS,
};

export interface GenerateInvoiceOptions {
  tenantId?: string;
  /** Storefront callers: restrict to this customer's own order. */
  customerId?: string;
  deps?: Partial<InvoiceDeps>;
}
export interface GenerateInvoiceResult {
  pdfUrl: string;
  regenerated: boolean;
  invoiceNumber: number;
}

const inflight = new Map<string, Promise<{ storedUrl: string; regenerated: boolean; invoiceNumber: number }>>();

// Results of the last RECENT_MS: a request whose snapshot was read before a concurrent identical
// generation finished reuses that result instead of uploading a duplicate.
const RECENT_MS = 30_000;
const recent = new Map<string, { storedUrl: string; invoiceNumber: number; at: number }>();

async function resolveTenant(orderId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`SELECT * FROM get_order_tenant_context(${orderId})`;
  return rows[0]?.tenant_id ?? null;
}

interface Loaded {
  data: InvoiceData;
  hash: string;
  url: string | null;
  storedHash: string | null;
  generatedAt: Date | null;
  staleAt: Date | null;
  status: string;
}

async function allocateInvoiceNumber(tenantId: string, orderId: string, customerId?: string): Promise<number | null> {
  // Short transaction on purpose: the counter row lock is held only for these two statements, so
  // concurrent first-time invoices of one tenant queue briefly instead of timing out.
  return withTenantContext(tenantId, async (tx) => {
    // Ownership + order row lock in one statement (no row = not found / not yours).
    const locked = customerId
      ? await tx.$queryRaw<{ invoiceNumber: number | null; status: string }[]>`
          SELECT "invoiceNumber", status::text AS status FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} AND "customerId" = ${customerId} FOR UPDATE`
      : await tx.$queryRaw<{ invoiceNumber: number | null; status: string }[]>`
          SELECT "invoiceNumber", status::text AS status FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) return null;
    // Unpaid orders get no invoice - and must not consume a number.
    if ((INVOICE_STATUSES_BLOCKED as readonly string[]).includes(locked[0].status)) {
      throw new InvoiceError("not_available", "An invoice is available once payment has been confirmed.");
    }
    if (locked[0].invoiceNumber !== null) return Number(locked[0].invoiceNumber);
    // Counter bump + order assignment in ONE statement; the order row is already locked, so a
    // concurrent request for the same order waits and then sees the number (never double-bumps).
    const rows = await tx.$queryRaw<{ invoiceNumber: number }[]>`
      WITH c AS (
        INSERT INTO "TenantInvoiceCounter" ("tenantId", "lastNumber") VALUES (${tenantId}, 1)
        ON CONFLICT ("tenantId") DO UPDATE SET "lastNumber" = "TenantInvoiceCounter"."lastNumber" + 1, "updatedAt" = now()
        RETURNING "lastNumber"
      )
      UPDATE "Order" SET "invoiceNumber" = (SELECT "lastNumber" FROM c)
      WHERE id = ${orderId} AND "tenantId" = ${tenantId} AND "invoiceNumber" IS NULL
      RETURNING "invoiceNumber"`;
    return Number(rows[0].invoiceNumber);
  });
}

async function loadAndNumber(tenantId: string, orderId: string, customerId?: string): Promise<Loaded | null> {
  const invoiceNumber = await allocateInvoiceNumber(tenantId, orderId, customerId);
  if (invoiceNumber === null) return null;
  return withTenantContext(tenantId, async (tx) => {
    const o = await tx.order.findFirstOrThrow({
      where: { id: orderId, tenantId },
      select: {
        id: true,
        createdAt: true,
        status: true,
        currency: true,
        subtotal: true,
        discountAmount: true,
        tax: true,
        total: true,
        refundedAmount: true,
        shippingAddress: true,
        invoicePdfUrl: true,
        invoiceContentHash: true,
        invoiceGeneratedAt: true,
        invoiceStaleAt: true,
        customer: { select: { name: true, email: true } },
        items: { orderBy: { id: "asc" }, select: { name: true, price: true, quantity: true } },
        tenant: { select: { name: true, supportEmail: true, theme: { select: { primaryColor: true } } } },
      },
    });
    const data: InvoiceData = {
      orderId: o.id,
      invoiceNumber,
      createdAt: o.createdAt.toISOString(),
      status: o.status,
      currency: o.currency,
      subtotal: Number(o.subtotal),
      discountAmount: Number(o.discountAmount),
      tax: Number(o.tax),
      total: Number(o.total),
      refundedAmount: Number(o.refundedAmount),
      tenantName: o.tenant.name,
      primaryColor: o.tenant.theme?.primaryColor ?? "#1B5E20",
      supportEmail: o.tenant.supportEmail,
      customerName: o.customer.name,
      customerEmail: o.customer.email,
      shippingAddress: o.shippingAddress,
      lines: o.items.map((i) => ({ name: i.name, quantity: i.quantity, price: Number(i.price) })),
    };
    return {
      data,
      hash: invoiceContentHash(data),
      url: o.invoicePdfUrl,
      storedHash: o.invoiceContentHash,
      generatedAt: o.invoiceGeneratedAt,
      staleAt: o.invoiceStaleAt,
      status: o.status,
    };
  });
}

export async function generateInvoicePdf(orderId: string, opts: GenerateInvoiceOptions = {}): Promise<GenerateInvoiceResult> {
  const deps: InvoiceDeps = { ...defaultDeps, ...opts.deps };
  const tenantId = opts.tenantId ?? (await resolveTenant(orderId));
  if (!tenantId) throw new InvoiceError("not_found", "Order not found.");

  const loaded = await loadAndNumber(tenantId, orderId, opts.customerId);
  if (!loaded) throw new InvoiceError("not_found", "Order not found.");
  if ((INVOICE_STATUSES_BLOCKED as readonly string[]).includes(loaded.status)) {
    throw new InvoiceError("not_available", "An invoice is available once payment has been confirmed.");
  }

  const isStale = !!loaded.staleAt && (!loaded.generatedAt || loaded.staleAt > loaded.generatedAt);
  if (loaded.url && loaded.storedHash === loaded.hash) {
    if (isStale) {
      // Flagged stale but the rendered content is identical: just clear the flag (compare-and-set).
      await withTenantContext(tenantId, (tx) =>
        tx.order.updateMany({ where: { id: orderId, tenantId, invoiceStaleAt: loaded.staleAt }, data: { invoiceStaleAt: null } })
      );
    }
    return { pdfUrl: deps.sign(loaded.url), regenerated: false, invoiceNumber: loaded.data.invoiceNumber };
  }

  const key = `${orderId}:${loaded.hash}`;
  const done = recent.get(key);
  if (done && Date.now() - done.at < RECENT_MS) {
    return { pdfUrl: deps.sign(done.storedUrl), regenerated: false, invoiceNumber: done.invoiceNumber };
  }
  let job = inflight.get(key);
  if (!job) {
    job = produce(tenantId, orderId, loaded, deps).finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  const out = await job;
  recent.set(key, { storedUrl: out.storedUrl, invoiceNumber: out.invoiceNumber, at: Date.now() });
  if (recent.size > 500) recent.delete(recent.keys().next().value as string);
  return { pdfUrl: deps.sign(out.storedUrl), regenerated: out.regenerated, invoiceNumber: out.invoiceNumber };
}

async function produce(tenantId: string, orderId: string, l: Loaded, deps: InvoiceDeps) {
  let uploaded: AuthenticatedUploadResult;
  try {
    uploaded = await withTimeout(
      async () => {
        await new Promise<void>((r) => setImmediate(r)); // yield: never start CPU work in the request's own tick
        let pdf: Buffer;
        try {
          pdf = deps.render(l.data);
        } catch (e) {
          throw new InvoiceError("render_failed", `Could not render the invoice (${(e as Error).message}).`);
        }
        try {
          return await callWithPolicy(VENDOR_POLICIES.cloudinary, () =>
            deps.upload(pdf, { folder: `agrosphere/invoices/${tenantId}`, publicId: `inv-${orderId}-${l.hash.slice(0, 16)}.pdf` })
          );
        } catch (e) {
          throw new InvoiceError("storage_failed", `Could not store the invoice (${(e as Error).name}).`);
        }
      },
      deps.timeoutMs,
      { label: "invoice generation" }
    );
  } catch (e) {
    if (e instanceof InvoiceError) throw e;
    throw new InvoiceError("timeout", "Invoice generation timed out.");
  }
  const previous = l.url;
  const now = deps.now();
  // Compare-and-set on the stale marker we read: if a refund landed mid-generation the flag stays set
  // (nothing is overwritten) and the next call regenerates from the newer content.
  const applied = await withTenantContext(tenantId, (tx) =>
    tx.order.updateMany({
      where: { id: orderId, tenantId, invoiceStaleAt: l.staleAt },
      data: { invoicePdfUrl: uploaded.url, invoiceContentHash: l.hash, invoiceGeneratedAt: now, invoiceStaleAt: null },
    })
  );
  if (applied.count === 1 && previous && previous !== uploaded.url) void deps.destroy(previous).catch(() => false);
  return { storedUrl: uploaded.url, regenerated: true, invoiceNumber: l.data.invoiceNumber };
}
