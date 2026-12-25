// F-1097: the delivered email carries the invoice PDF; other statuses do not; a render failure never blocks the email.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as H from "../helpers/audit-a.mts";
test("delivered email attaches the invoice PDF", async () => {
  const a = await H.seedTenant("standard");
  try {
    const o = await H.mkOrder(a, a.c1, [[0, 2]], { status: "delivered" });
    const { resend } = await import("../../lib/resend");
    const { renderInvoiceBuffer } = await import("../../lib/orders/generate-invoice");
    const { sendOrderStatusEmail } = await import("../../lib/notifications/orders");
    const inv = await renderInvoiceBuffer(o.id);
    assert.ok(inv && inv.pdf.subarray(0, 5).toString() === "%PDF-" && /^invoice-\d{6}\.pdf$/.test(inv.filename), "a real PDF");
    const sent: any[] = [];
    const original = resend.emails.send;
    (resend.emails as any).send = async (p: unknown) => { sent.push(p); return { data: { id: "x" }, error: null }; };
    try {
      const base = { customerEmail: "c@f1097.invalid", customerName: "Cee", tenantName: "Shop", orderId: o.id };
      await sendOrderStatusEmail({ ...base, status: "delivered" } as never);
      await sendOrderStatusEmail({ ...base, status: "shipped" } as never);
    } finally { (resend.emails as any).send = original; }
    assert.equal(sent.length, 2);
    const [delivered, shipped] = sent;
    assert.equal(delivered.attachments?.length, 1);
    assert.equal(delivered.attachments[0].content.subarray(0, 5).toString(), "%PDF-");
    assert.ok(String(delivered.html).includes("invoice is attached"));
    assert.equal(shipped.attachments, undefined, "only the delivered email carries the invoice");
    const none = await renderInvoiceBuffer("does-not-exist-order");
    assert.equal(none, null);
  } finally { await H.purgeAll(a.T); }
});
