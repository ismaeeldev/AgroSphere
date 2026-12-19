// DEV-ONLY: purge the audit-b4 throwaway tenant (abt4) and report leftovers.
const { prisma } = await import("../../lib/prisma");
const { deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
try {
  await deleteThrowawayDemoTenant("abt4").catch((e) => console.error("purge failed", String(e).slice(0, 200)));
  console.log("leftover abt4:", await prisma.tenant.count({ where: { subdomain: "abt4" } }));
} finally { await prisma.$disconnect(); }
