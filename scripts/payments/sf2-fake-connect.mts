// SF2 live-test helper: flips the throwaway tenant sf2l to "payments ready" with a FAKE connect id (no Stripe call is made below the minimum order).
const { prisma } = await import("../../lib/prisma");
const on = process.argv[2] !== "off";
const r = await prisma.tenant.updateMany({ where: { subdomain: "sf2l", isDemo: true }, data: { stripeConnectAccountId: on ? "acct_sf2_fake" : null, stripeOnboardingComplete: on } });
console.log("updated", r.count, on ? "on" : "off");
await prisma.$disconnect();
