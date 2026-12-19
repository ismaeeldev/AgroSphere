// SF2 live-round helper (throwaway tenants with a very light and a very dark primary, tag sf2l / sf2d).
//   npx tsx --env-file=.env.local scripts/payments/sf2-live-tenants.mts create   -> provisions sf2l (#FFF1A6) and sf2d (#0A0F1F)
//   npx tsx --env-file=.env.local scripts/payments/sf2-live-tenants.mts purge    -> deletes them and prints the leftover count
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const TENANTS = [
  { sub: "sf2l", color: "#FFF1A6" },
  { sub: "sf2d", color: "#0A0F1F" },
];
const mode = process.argv[2];
try {
  if (mode === "create") {
    for (const t of TENANTS) {
      const { tenantId } = await provisionDemoTenant({ subdomain: t.sub, trigger: "test" });
      await withTenantContext(tenantId, (tx) => tx.tenantTheme.upsert({ where: { tenantId }, update: { primaryColor: t.color, customizedAt: new Date() }, create: { tenantId, primaryColor: t.color, customizedAt: new Date() } }));
      await prisma.tenant.update({ where: { id: tenantId }, data: { supportPhone: "+254 700 000 111", supportEmail: "help@" + t.sub + ".invalid", deliveryLeadTime: "Delivered in 2 to 4 working days", minimumOrderAmount: 150, shippingPolicy: "We ship Monday to Friday. Remote farms may add a day.", returnsPolicy: "Unopened products can be returned within the window. Opened chemicals cannot.", returnWindowDays: 14, taxId: "GST-" + t.sub.toUpperCase() }, select: { id: true } });
      console.log("created", t.sub, t.color);
    }
  } else if (mode === "purge") {
    for (const t of TENANTS) await deleteThrowawayDemoTenant(t.sub).catch((e) => console.error("cleanup failed", t.sub, String(e).slice(0, 200)));
    console.log("leftover sf2l/sf2d tenants:", await prisma.tenant.count({ where: { subdomain: { in: TENANTS.map((t) => t.sub) } } }));
  } else console.log("usage: create | purge");
} finally {
  await prisma.$disconnect();
}
