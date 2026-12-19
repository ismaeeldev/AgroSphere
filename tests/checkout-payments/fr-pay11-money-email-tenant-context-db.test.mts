// PAY-11 (payment audit 2026-12), real Neon THROWAWAY tenant, purged; Resend faked.
// Refund, refund-failed and dispute emails must run inside the order's tenant email context. That context is what lets the central Resend patch
// redirect DEMO tenants to the platform inbox and count the send against the tenant's daily cap; without it the demo visitor's typed address
// received the real refund mail and refund/dispute mail never counted against TENANT_EMAIL_DAILY_CAP.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { resend } = await import("../../lib/resend");
const { currentEmailTenant } = await import("../../lib/demo/email-policy");
const { sendRefundEmail, sendRefundFailedEmail, sendDisputeEmail } = await import("../../lib/notifications/refunds-disputes");
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

const seen: (string | undefined)[] = [];
(resend.emails as unknown as { send: unknown }).send = async () => { seen.push(currentEmailTenant()); return { data: { id: "x" }, error: null }; };

test("refund / refund-failed / dispute emails carry the order's tenant email context", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
  await sendRefundEmail({ orderId: o.id, customerEmail: "c@example.com", customerName: "C", tenantName: "T", currency: "USD", refundAmount: 5, totalRefunded: 5, orderTotal: 10, fullRefund: false, initiatedBy: "staff" } as never);
  await sendRefundFailedEmail({ orderId: o.id, customerEmail: "c@example.com", customerName: "C", tenantName: "T", currency: "USD", refundAmount: 5 } as never);
  await sendDisputeEmail({ staffEmails: ["s@example.com"], tenantName: "T", orderId: o.id, kind: "opened", amount: 10, currency: "USD", reason: "fraudulent", evidenceDueBy: null } as never);
  assert.deepEqual(seen, [fx.T, fx.T, fx.T]);
});
