// DEV-ONLY: PLATFORM batch-4 throwaway tenant "auditd1" (demo-seeded).  create | purge
//   npx tsx --env-file=.env.local scripts/storefront/commerce2-throwaway.mts create|purge
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUB = "auditd1";
const mode = process.argv[2];
try {
  if (mode === "create") {
    const r = await provisionDemoTenant({ subdomain: SUB, trigger: "test" });
    console.log("created", SUB, r.tenantId, JSON.stringify(r.counts));
  } else if (mode === "purge") {
    await deleteThrowawayDemoTenant(SUB).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
    console.log("leftover:", await prisma.tenant.count({ where: { subdomain: SUB } }));
  } else console.log("usage: create | purge");
} finally {
  await prisma.$disconnect();
}
