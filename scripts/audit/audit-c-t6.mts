const { prisma } = await import("../../lib/prisma");
const t = (await prisma.tenant.findUnique({ where: { subdomain: "aucc1" }, select: { id: true } }))!;
const r: any = await prisma.$queryRaw`SELECT SUM(price*stock)::float AS v, COUNT(*)::int n FROM "Product" WHERE "tenantId"=${t.id} AND "isActive" AND "archivedAt" IS NULL`;
const all: any = await prisma.$queryRaw`SELECT SUM(price*stock)::float AS v, COUNT(*)::int n FROM "Product" WHERE "tenantId"=${t.id}`;
console.log("stock value active", r[0], "all", all[0]);
await prisma.$disconnect();
