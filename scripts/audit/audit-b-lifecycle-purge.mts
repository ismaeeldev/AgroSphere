// DEV-ONLY (audit B): fully purges the abl-* lifecycle tenants (children first).   npx tsx --env-file=.env.local scripts/audit/audit-b-lifecycle-purge.mts
const { prisma } = await import("../../lib/prisma");
const { purgeTenant } = await import("../../tests/helpers/r12i.mts");
try {
  const ts = await prisma.tenant.findMany({ where: { subdomain: { startsWith: "abl-" } }, select: { id: true } });
  for (const t of ts) await purgeTenant(t.id).catch((e) => console.error("purge failed", String(e).slice(0, 150)));
  console.log("leftover", await prisma.tenant.count({ where: { subdomain: { startsWith: "abl-" } } }));
} finally { await prisma.$disconnect(); }
