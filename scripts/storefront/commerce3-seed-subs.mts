// DEV-ONLY: insert 3 confirmed + 1 pending subscribers on the THROWAWAY tenant cmrc3 only.
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const t = await prisma.tenant.findFirst({ where: { subdomain: "cmrc3" }, select: { id: true } });
if (!t) throw new Error("cmrc3 missing");
const now = new Date();
await withTenantContext(t.id, async (tx) => {
  for (const [i, status] of (["confirmed", "confirmed", "confirmed", "pending"] as const).entries()) {
    await tx.newsletterSubscriber.create({
      data: { tenantId: t.id, email: `sub${i}@cmrc3.test`, status, consentText: "test", confirmedAt: status === "confirmed" ? now : null },
    });
  }
});
console.log("seeded");
await prisma.$disconnect();
