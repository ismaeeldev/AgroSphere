const { prisma } = await import("../../lib/prisma");
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "cmrc3" }, select: { id: true, status: true, plan: true, stripeConnectAccountId: true, stripeOnboardingComplete: true, storeClosedMessage: true, isDemo: true } });
console.log(JSON.stringify(t));
await prisma.$disconnect();
