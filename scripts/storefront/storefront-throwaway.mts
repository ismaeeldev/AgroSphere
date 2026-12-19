// DEV-ONLY: STOREFRONT audit throwaway tenants "sflite" (default palette) and "sfdark" (very dark brand colors), demo-seeded.
//   npx tsx --env-file=.env.local scripts/storefront/storefront-throwaway.mts create|purge
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUBS = process.argv[3] ? [process.argv[3]] : ["sflite", "sfdark"];
const mode = process.argv[2];
try {
  if (mode === "create") {
    for (const sub of SUBS) {
      const { tenantId } = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
      const colors = sub === "sfdark" ? { primaryColor: "#0B1F14", secondaryColor: "#14301F", accentColor: "#E0B13A" } : { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227" };
      await withTenantContext(tenantId, (tx) => tx.tenantTheme.upsert({ where: { tenantId }, update: { ...colors, customizedAt: new Date() }, create: { tenantId, ...colors, customizedAt: new Date() } }));
      await prisma.tenant.update({ where: { id: tenantId }, data: { supportPhone: "+254 700 000 111", supportEmail: "help@" + sub + ".invalid", deliveryLeadTime: "Delivered in 2 to 4 working days", minimumOrderAmount: 150, shippingPolicy: "We ship Monday to Friday.", returnsPolicy: "Unopened products can be returned within the window.", returnWindowDays: 14 }, select: { id: true } });
      console.log("created+themed", sub, tenantId);
    }
  } else if (mode === "purge") {
    for (const sub of SUBS) {
      await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", sub, String(e).slice(0, 300)));
      console.log("leftover", sub, await prisma.tenant.count({ where: { subdomain: sub } }));
    }
  } else console.log("usage: create | purge");
} finally {
  await prisma.$disconnect();
}
