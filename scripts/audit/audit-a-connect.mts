// DEV-ONLY (audit A): call startOnboarding for the aaud-appr throwaway (Stripe TEST) and print the error or link host.
const { prisma } = await import("../../lib/prisma");
const { startOnboarding } = await import("../../lib/stripe/connect");
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "aaud-appr" } });
try { const url = await startOnboarding(t.id, "http://aaud-appr.localhost:3300"); console.log("OK", new URL(url).host); } catch (e) { console.log("ERR", (e as Error).name, (e as Error).message.slice(0, 300)); }
console.log(JSON.stringify(await prisma.tenant.findUnique({ where: { id: t.id }, select: { stripeConnectAccountId: true } })));
await prisma.$disconnect();
