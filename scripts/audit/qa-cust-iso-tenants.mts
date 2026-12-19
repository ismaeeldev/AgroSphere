// QA helper: two throwaway tenants (qcia, qcib) for customer-isolation testing. create | purge
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUBS = ["qcia", "qcib"];
const mode = process.argv[2];
try {
  if (mode === "create") for (const s of SUBS) { const r = await provisionDemoTenant({ subdomain: s, trigger: "test" }); console.log("created", s, r.tenantId); }
  else if (mode === "purge") {
    for (const s of SUBS) await deleteThrowawayDemoTenant(s).catch((e) => console.error("cleanup failed", s, String(e).slice(0, 200)));
    console.log("leftover:", await prisma.tenant.count({ where: { subdomain: { in: SUBS } } }));
  } else console.log("usage: create | purge");
} finally { await prisma.$disconnect(); }
