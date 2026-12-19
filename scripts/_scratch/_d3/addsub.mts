const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "d3a" }, select: { id: true } });
console.log(t.id);
const n = await withTenantContext(t.id, (tx) => tx.newsletterSubscriber.count({ where: { tenantId: t.id } }));
console.log("subscribers", n);
if (!n) await withTenantContext(t.id, (tx) => tx.newsletterSubscriber.create({ data: { tenantId: t.id, email: "d3.sub@example.test", status: "confirmed", consentText: "d3 test" } as never }));
console.log("after", await withTenantContext(t.id, (tx) => tx.newsletterSubscriber.count({ where: { tenantId: t.id } })));
await prisma.$disconnect();
