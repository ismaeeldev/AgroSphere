// D3: throwaway tenants d3a/d3b. create|purge
const { prisma } = await import("../../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../../lib/demo/provision");
const SUBS = (process.env.D3_SUBS ?? "d3a,d3b").split(",");
const mode = process.argv[2];
try {
  if (mode === "create") for (const s of SUBS) { const r = await provisionDemoTenant({ subdomain: s, trigger: "test" }); console.log("created", s, r.tenantId); }
  else if (mode === "purge") {
    for (const s of SUBS) await deleteThrowawayDemoTenant(s).catch((e: unknown) => console.error("cleanup failed", s, String(e).slice(0, 200)));
    console.log("leftover:", await prisma.tenant.count({ where: { subdomain: { in: SUBS } } }));
  }
} finally { await prisma.$disconnect(); }
