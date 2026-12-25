// DEV-ONLY (PLATFORM batch 3): throwaway tenant "pb3" for real mutating passes.
//   npx tsx --env-file=.env.local scripts/dashboard/dash-b3-tenant.mts create | plan <startup|standard|business> | purge
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUB = "pb3";
const mode = process.argv[2];
try {
  if (mode === "create") {
    const { tenantId } = await provisionDemoTenant({ subdomain: SUB, trigger: "test" });
    console.log("created", SUB, tenantId);
  } else if (mode === "plan") {
    const plan = process.argv[3] as "startup" | "standard" | "business";
    await prisma.tenant.update({ where: { subdomain: SUB }, data: { plan }, select: { id: true } });
    console.log("plan ->", plan);
  } else if (mode === "purge") {
    await deleteThrowawayDemoTenant(SUB).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
    console.log("leftover pb3 tenants:", await prisma.tenant.count({ where: { subdomain: SUB } }));
  } else console.log("usage: create | plan <p> | purge");
} finally {
  await prisma.$disconnect();
}
