const { prisma } = await import("../../../lib/prisma");
console.log(await prisma.tenant.findMany({ where: { subdomain: { in: ["d3a","d3b"] } }, select: { subdomain: true, id: true, status: true } }));
await prisma.$disconnect();
