const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "d3a" }, select: { id: true } });
for (const id of ["dm_d3a_ord_03", "dm_d3a_ord_06"]) console.log(await withTenantContext(t.id, (tx) => tx.order.updateMany({ where: { tenantId: t.id, id }, data: { stripePaymentIntentId: "pi_d3_fake_" + id } })));
await prisma.$disconnect();
