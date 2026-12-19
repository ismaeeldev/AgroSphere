// DEV-ONLY (audit C): throwaway demo-seeded tenants aucc1/aucc2.  npx tsx --env-file=.env.local scripts/audit/audit-c-setup.mts create|purge
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUBS = (process.env.AUCC_SUBS ?? "aucc1,aucc2").split(",");
try {
  if (process.argv[2] === "create") for (const s of SUBS) { const r = await provisionDemoTenant({ subdomain: s, trigger: "test" }); console.log("created", s, r.tenantId, JSON.stringify(r.counts)); }
  else if (process.argv[2] === "purge") {
    for (const s of SUBS) await deleteThrowawayDemoTenant(s).catch((e) => console.error("cleanup failed", s, String(e).slice(0, 200)));
    console.log("leftover:", await prisma.tenant.count({ where: { subdomain: { in: SUBS } } }));
  } else console.log("usage: create|purge");
} finally { await prisma.$disconnect(); }
