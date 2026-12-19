const { prisma } = await import("../../../lib/prisma");
const on = process.argv[2] !== "off";
console.log(await prisma.tenant.updateMany({ where: { subdomain: "d3a", isDemo: true }, data: { stripeConnectAccountId: on ? "acct_d3_fake" : null, stripeOnboardingComplete: on } }));
await prisma.$disconnect();
