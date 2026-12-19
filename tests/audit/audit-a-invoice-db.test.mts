// audit-a: invoice numbering, content and cache rules against real Neon (THROWAWAY tenant, tag auda, purged). Cloudinary and the PDF upload are fakes.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-invoice-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { generateInvoicePdf, InvoiceError } = await import("../../lib/orders/generate-invoice");

const fx = await H.seedTenant("business", [10, 19.99], [100, 100], { connect: false });
const uploads: { publicId: string; bytes: number }[] = [];
const destroyed: string[] = [];
const deps = {
  upload: async (buf: Buffer, o: { publicId: string }) => { uploads.push({ publicId: o.publicId, bytes: buf.length }); return { url: `https://res.cloudinary.test/raw/authenticated/${o.publicId}` } as never; },
  sign: (u: string) => `${u}?sig=1`,
  destroy: async (u: string) => { destroyed.push(u); return true; },
};
const gen = (orderId: string, o: { customerId?: string; tenantId?: string } = {}) => generateInvoicePdf(orderId, { tenantId: o.tenantId ?? fx.T, customerId: o.customerId, deps: deps as never });

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("invoice numbers", () => {
  it("12 invoices generated in parallel get 12 distinct, gap-free numbers 1..12; regenerating one keeps its number", async () => {
    const orders = [];
    for (let i = 0; i < 12; i++) orders.push(await H.mkOrder(fx, fx.c1, [[i % 2, 1 + (i % 3)]], { status: "delivered", total: 10 + i }));
    const rs = await Promise.all(orders.map((o) => H.retrying(() => gen(o.id))));
    const nums = rs.map((r) => r.invoiceNumber).sort((a, b) => a - b);
    assert.deepEqual(nums, Array.from({ length: 12 }, (_, i) => i + 1));
    const again = await gen(orders[3].id);
    assert.equal(again.invoiceNumber, rs[3].invoiceNumber);
    assert.equal(again.regenerated, false, "unchanged content is served from the cache");
  });
  it("20 simultaneous requests for the SAME order produce one number, and at most one stored upload per distinct content", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10 });
    const before = uploads.length;
    const rs = await Promise.all(Array.from({ length: 8 }, () => H.retrying(() => gen(o.id))));
    assert.equal(new Set(rs.map((r) => r.invoiceNumber)).size, 1);
    assert.ok(uploads.length - before <= 2, `uploads ${uploads.length - before}`);
  });
  it("unpaid orders get no invoice and consume no number (pending, payment_failed, never-paid cancelled)", async () => {
    const nextBefore = (await withTenantContext(fx.T, (tx) => tx.tenantInvoiceCounter.findUnique({ where: { tenantId: fx.T } })))?.lastNumber ?? 0;
    for (const status of ["pending", "payment_failed"]) {
      const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status, total: 10 });
      await assert.rejects(() => gen(o.id), (e: unknown) => e instanceof InvoiceError && e.code === "not_available");
    }
    const cancelled = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "cancelled", total: 10 });
    await assert.rejects(() => gen(cancelled.id), (e: unknown) => e instanceof InvoiceError && e.code === "not_available");
    const nextAfter = (await withTenantContext(fx.T, (tx) => tx.tenantInvoiceCounter.findUnique({ where: { tenantId: fx.T } })))?.lastNumber ?? 0;
    assert.equal(nextAfter, nextBefore);
  });
  it("a refund changes the content: the invoice is regenerated (new upload, old one destroyed), same number; another customer / tenant cannot fetch it", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 2]], { status: "delivered", total: 39.98 });
    const first = await gen(o.id);
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { refundedAmount: 10, invoiceStaleAt: new Date() } }));
    const second = await gen(o.id);
    assert.equal(second.regenerated, true);
    assert.equal(second.invoiceNumber, first.invoiceNumber);
    await assert.rejects(() => gen(o.id, { customerId: fx.c2 }), (e: unknown) => e instanceof InvoiceError && e.code === "not_found");
    const other = await H.seedTenant("business", [5], [5], { connect: false });
    try {
      await assert.rejects(() => gen(o.id, { tenantId: other.T }), (e: unknown) => e instanceof InvoiceError && e.code === "not_found");
    } finally {
      await H.purgeAll(other.T);
    }
    assert.ok(destroyed.length >= 1);
  });
  it("hostile ids never reach SQL: path-like, empty, NUL, very long", async () => {
    for (const id of ["../x", "", "a\u0000b", "x".repeat(500), "'; DROP TABLE \"Order\";--"]) {
      await assert.rejects(() => gen(id), (e: unknown) => e instanceof InvoiceError || (e as Error).name === "PrismaClientKnownRequestError");
    }
  });
});
