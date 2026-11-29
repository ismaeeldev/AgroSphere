// Purges any leftover rg2 throwaway tenants (a killed test run) and reports what is left. Run: npx tsx --env-file=.env.local tests/manual/rg2-cleanup.mts
import { purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const rows = await prisma.tenant.findMany({ where: { OR: [{ subdomain: { startsWith: "rg2a-" } }, { subdomain: { startsWith: "rg2b-" } }, { subdomain: { startsWith: "rg2s-" } }, { subdomain: { startsWith: "rg2va-" } }, { subdomain: { startsWith: "rg2vb-" } }] }, select: { id: true, subdomain: true } });
for (const t of rows) {
  await withTenantContext(t.id, (tx) => tx.$executeRaw`DELETE FROM "ChatMessage" WHERE "chatSessionId" IN (SELECT id FROM "ChatSession" WHERE "tenantId" = ${t.id})`).catch(() => undefined);
  await purgeTenant(t.id);
}
const left = await prisma.tenant.count({ where: { OR: [{ subdomain: { startsWith: "rg2" } }] } });
console.log(`purged ${rows.length} leftover tenants; rg2* tenants left: ${left}`);
await prisma.$disconnect();
