// Agent A: temporary edits on the THROWAWAY sflite tenant only. Usage: npx tsx --env-file=.env.local scripts/storefront/sfa-sflite-mutate.mts set|archive|restore
import { writeFileSync, readFileSync, existsSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const SUB = "sflite";
const STATE = "scripts/.sfa-sflite-state.json";
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: SUB }, select: { id: true } });
const cmd = process.argv[2];
const ps = await withTenantContext(t.id, (tx) => tx.product.findMany({ where: { tenantId: t.id, isActive: true, archivedAt: null, regulatoryClass: "general_use" }, orderBy: { id: "asc" }, take: 3, select: { id: true, approvedLabelUrl: true, requiresApplicatorCredential: true, archivedAt: true } }));
if (cmd === "set") {
  writeFileSync(STATE, JSON.stringify(ps));
  await withTenantContext(t.id, (tx) => tx.product.updateMany({ where: { id: ps[0].id, tenantId: t.id }, data: { approvedLabelUrl: "https://example.com/label.pdf", requiresApplicatorCredential: true } }));
  console.log("set", ps[0].id, ps[1].id, ps[2].id);
} else if (cmd === "archive") {
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  await withTenantContext(t.id, (tx) => tx.product.updateMany({ where: { id: s[1].id, tenantId: t.id }, data: { archivedAt: new Date() } }));
  console.log("archived", s[1].id);
} else if (cmd === "restore" && existsSync(STATE)) {
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  for (const p of s) await withTenantContext(t.id, (tx) => tx.product.updateMany({ where: { id: p.id, tenantId: t.id }, data: { approvedLabelUrl: p.approvedLabelUrl, requiresApplicatorCredential: p.requiresApplicatorCredential, archivedAt: p.archivedAt } }));
  console.log("restored", s.length);
}
await prisma.$disconnect();
