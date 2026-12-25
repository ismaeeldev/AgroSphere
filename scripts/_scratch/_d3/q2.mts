const { prisma } = await import("../../../lib/prisma");
const { withPlatformContext } = await import("../../../lib/auth-db");
console.log(await withPlatformContext((tx) => tx.user.findMany({ where: { tenantId: null }, select: { email: true, roles: true, mfaEnabled: true } })));
await prisma.$disconnect();
