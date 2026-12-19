// DEV-ONLY (audit B): adds one SupportTicket, OrderNote, ReturnRequest, NewsletterSubscriber, StaffInvite, CustomerMessage to a throwaway tenant (ids returned by audit-b-ids.mts).
//   npx tsx --env-file=.env.local scripts/audit/audit-b-seed.mts <subdomain>
import { createHash } from "node:crypto";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const sub = process.argv[2];
try {
  const t = await prisma.tenant.findUnique({ where: { subdomain: sub }, select: { id: true } });
  if (!t) throw new Error("no tenant");
  await withTenantContext(t.id, async (tx) => {
    const order = await tx.order.findFirst({ select: { id: true, customerId: true } });
    const owner = await tx.user.findFirst({ where: { tenantId: t.id, roles: { has: "tenant_owner" } }, select: { id: true } });
    const cust = await tx.user.findFirst({ where: { tenantId: t.id, roles: { has: "customer" } }, select: { id: true, email: true, name: true } });
    if (!order || !owner || !cust) throw new Error("fixtures missing");
    await tx.supportTicket.create({ data: { tenantId: t.id, type: "tenant_support", submittedBy: "owner@example.test", subject: "audit-b ticket", body: "x", submittedByUserId: owner.id } });
    await tx.orderNote.create({ data: { orderId: order.id, authorUserId: owner.id, authorNameSnapshot: "Owner", body: "audit-b note" } });
    await tx.returnRequest.create({ data: { tenantId: t.id, orderId: order.id, customerId: cust.id, reason: "audit-b" } });
    await tx.newsletterSubscriber.create({ data: { tenantId: t.id, email: `sub-${sub}@example.test`, consentText: "x" } });
    await tx.staffInvite.create({ data: { tenantId: t.id, email: `inv-${sub}@example.test`, roles: ["order_manager"], token: createHash("sha256").update("audit-b-" + sub).digest("hex"), expiresAt: new Date(Date.now() + 86400_000), invitedBy: owner.id } });
    await tx.customerMessage.create({ data: { tenantId: t.id, customerId: cust.id, name: cust.name, email: cust.email, subject: "audit-b", body: "x" } });
  });
  console.log("seeded", sub);
} finally { await prisma.$disconnect(); }
