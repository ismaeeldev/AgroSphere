// DEV-ONLY: print a bundle id of the throwaway tenant cmrc3.
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const t = await prisma.tenant.findFirst({ where: { subdomain: "cmrc3" }, select: { id: true } });
const b = await withTenantContext(t!.id, (tx) => tx.bundle.findFirst({ where: { tenantId: t!.id }, select: { id: true } }));
console.log(b?.id);
await prisma.$disconnect();
