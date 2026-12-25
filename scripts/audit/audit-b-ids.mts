// DEV-ONLY (audit B): dumps a few real ids per tenant-scoped model for the throwaway tenants, for the cross-tenant IDOR probe.
//   npx tsx --env-file=.env.local scripts/audit/audit-b-ids.mts <subdomain> <out.json>
import { writeFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const sub = process.argv[2]; const out = process.argv[3];
const MODELS: Record<string, string> = { product: "Product", order: "Order", orderNote: "OrderNote", bundle: "Bundle", category: "Category", discount: "Discount", caseStudy: "CaseStudy", ticket: "SupportTicket", ret: "ReturnRequest", review: "ProductReview", subscriber: "NewsletterSubscriber", document: "TenantDocument", chatSession: "ChatSession", crop: "CropOption", dosage: "ProductDosageConfig", listing: "OfficerTenantListing", staffInvite: "StaffInvite", audit: "AuditLog", customerMessage: "CustomerMessage" };
try {
  const t = await prisma.tenant.findUnique({ where: { subdomain: sub }, select: { id: true } });
  if (!t) throw new Error("no tenant");
  const ids: Record<string, string[]> = {};
  for (const [k, table] of Object.entries(MODELS)) {
    ids[k] = await withTenantContext(t.id, async (tx) => (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${table}" LIMIT 2`)).map((r) => r.id)).catch((e) => { console.error("skip", table, String(e).slice(-120)); return []; });
  }
  await withTenantContext(t.id, async (tx) => {
    const users = await tx.$queryRawUnsafe<{ id: string; roles: string }[]>(`SELECT id, roles::text AS roles FROM "User" WHERE "tenantId" = $1`, t.id);
    ids.customer = users.filter((u) => u.roles === "{customer}").slice(0, 2).map((u) => u.id);
    ids.staff = users.filter((u) => u.roles !== "{customer}").map((u) => u.id);
  });
  writeFileSync(out, JSON.stringify({ tenantId: t.id, ids }, null, 1));
  console.log(Object.entries(ids).map(([k, v]) => `${k}:${v.length}`).join(" "));
} finally { await prisma.$disconnect(); }
