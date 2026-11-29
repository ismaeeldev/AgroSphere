import { lineTraceDetail } from "@/lib/orders/line-trace-detail";
import { dealerLicenceLine } from "@/lib/store-policies/dealer-licence";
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
import { groupOrderLines } from "@/lib/bundles/shared";
import { invoiceContentHash, renderInvoicePdf, type InvoiceAssets, type InvoiceData } from "./invoice-pdf";
import { PLATFORM_LOGO_KEY, isInvoiceLogoUrl, loadInvoiceLogo } from "./invoice-logo";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";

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

/**
 * An order that was cancelled BEFORE it was ever paid (cancelled from pending, or an oversold order closed with no
 * online payment on record) has no invoice either: no Stripe PaymentIntent and stock was never decremented (the
 * decrement is part of the pending -> payment_confirmed transition). Such an order must not consume a number.
 */
export function isUnpaidCancellation(o: { status: string; stripePaymentIntentId: string | null; stockDecrementedAt: Date | null }): boolean {
  return o.status === "cancelled" && o.stripePaymentIntentId === null && o.stockDecrementedAt === null;
}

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
  render: (d: InvoiceData, assets?: InvoiceAssets) => Buffer;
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
    type Locked = { invoiceNumber: number | null; status: string; stripePaymentIntentId: string | null; stockDecrementedAt: Date | null };
    const locked = customerId
      ? await tx.$queryRaw<Locked[]>`
          SELECT "invoiceNumber", status::text AS status, "stripePaymentIntentId", "stockDecrementedAt" FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} AND "customerId" = ${customerId} FOR UPDATE`
      : await tx.$queryRaw<Locked[]>`
          SELECT "invoiceNumber", status::text AS status, "stripePaymentIntentId", "stockDecrementedAt" FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) return null;
    // Unpaid orders get no invoice - and must not consume a number.
    if ((INVOICE_STATUSES_BLOCKED as readonly string[]).includes(locked[0].status) || (locked[0].invoiceNumber === null && isUnpaidCancellation(locked[0]))) {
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
        customerTaxId: true,
        invoicePdfUrl: true,
        invoiceContentHash: true,
        invoiceGeneratedAt: true,
        invoiceStaleAt: true,
        customer: { select: { name: true, email: true } },
        items: { orderBy: { id: "asc" }, select: { id: true, lotNumber: true, lotExpiryDate: true, registrationNumber: true, name: true, price: true, quantity: true, bundleId: true, bundleName: true, bundleQuantity: true, bundleUnitPrice: true } },
        tenant: { select: { name: true, supportEmail: true, timezone: true, taxId: true, legalName: true, legalAddress: true, dealerLicenceNo: true, dealerLicenceIssuer: true, dealerLicenceExpiry: true, subdomain: true, theme: { select: { primaryColor: true, logoUrl: true } } } },
      },
    });
    const data: InvoiceData = {
      orderId: o.id,
      invoiceNumber,
      createdAt: o.createdAt.toISOString(),
      ...(o.tenant.timezone && o.tenant.timezone !== "UTC" ? { timezone: o.tenant.timezone } : {}),
      status: o.status,
      currency: o.currency,
      subtotal: Number(o.subtotal),
      discountAmount: Number(o.discountAmount),
      tax: Number(o.tax),
      total: Number(o.total),
      refundedAmount: Number(o.refundedAmount),
      tenantName: o.tenant.name,
      primaryColor: o.tenant.theme?.primaryColor ?? "#1B5E20",
      // The store's own logo; the public demo store (no uploaded logo) prints the AgroSphere mark. Anyone else without a logo gets a monogram.
      ...(isInvoiceLogoUrl(o.tenant.theme?.logoUrl) ? { logoKey: o.tenant.theme!.logoUrl as string } : isDemoTenantSubdomain(o.tenant.subdomain) ? { logoKey: PLATFORM_LOGO_KEY } : {}),
      layoutVersion: 2,
      supportEmail: o.tenant.supportEmail,
      customerName: o.customer?.name ?? "Customer",
      customerEmail: o.customer?.email ?? "",
      shippingAddress: o.shippingAddress,
      ...(o.tenant.taxId ? { sellerTaxId: o.tenant.taxId } : {}),
      ...(o.tenant.legalName ? { sellerLegalName: o.tenant.legalName } : {}),
      ...(o.tenant.legalAddress ? { sellerLegalAddress: o.tenant.legalAddress } : {}),
      ...(dealerLicenceLine({ no: o.tenant.dealerLicenceNo, issuer: o.tenant.dealerLicenceIssuer, expiry: o.tenant.dealerLicenceExpiry }) ? { sellerDealerLicence: dealerLicenceLine({ no: o.tenant.dealerLicenceNo, issuer: o.tenant.dealerLicenceIssuer, expiry: o.tenant.dealerLicenceExpiry })! } : {}),
      ...(o.customerTaxId ? { customerTaxId: o.customerTaxId } : {}),
      // Module 12.3: a bundle purchase is ONE line at Bundle.price x bundleQuantity (so lines sum to Order.subtotal).
      lines: groupOrderLines(o.items.map((i) => ({ ...i, price: Number(i.price), bundleUnitPrice: i.bundleUnitPrice == null ? null : Number(i.bundleUnitPrice) }))).map((g) =>
        g.kind === "bundle"
          ? { name: g.name + " (bundle)", quantity: g.quantity, price: g.unitPrice, detail: "Includes: " + g.constituents.map((c) => c.quantity + " x " + c.name).join(", ") }
          : { name: g.item.name, quantity: g.item.quantity, price: g.item.price, ...(lineTraceDetail(g.item) ? { detail: lineTraceDetail(g.item)! } : {}) }
      ),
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

/**
 * F-1097: the invoice rendered as bytes for an e-mail attachment (the stored copy is behind an authenticated URL that is never mailed). Numbers the invoice the
 * same way the download does, never uploads, and returns null when the order has no invoice yet (payment not confirmed) or does not exist.
 */
export async function renderInvoiceBuffer(orderId: string, opts: { tenantId?: string; deps?: Partial<InvoiceDeps> } = {}): Promise<{ pdf: Buffer; filename: string } | null> {
  const tenantId = opts.tenantId ?? (await resolveTenant(orderId));
  if (!tenantId) return null;
  const loaded = await loadAndNumber(tenantId, orderId);
  if (!loaded || (INVOICE_STATUSES_BLOCKED as readonly string[]).includes(loaded.status)) return null;
  const render = opts.deps?.render ?? defaultDeps.render;
  const assets: InvoiceAssets = { logo: await loadInvoiceLogo(loaded.data.logoKey) };
  return { pdf: render(loaded.data, assets), filename: `invoice-${String(loaded.data.invoiceNumber).padStart(6, "0")}.pdf` };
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
        const assets: InvoiceAssets = { logo: await loadInvoiceLogo(l.data.logoKey) };
        try {
          pdf = deps.render(l.data, assets);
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
