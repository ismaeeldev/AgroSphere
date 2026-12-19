// DEV-ONLY (audit A): list/purge audit-A throwaway tenants (subdomain prefix "aaud").  npx tsx --env-file=.env.local scripts/audit/audit-a-peek.mts [purge]
const { prisma } = await import("../../lib/prisma");
const rows = await prisma.tenant.findMany({ where: { OR: [{ subdomain: { startsWith: "aaud" } }, { name: { startsWith: "Audit A " } }] }, select: { id: true, subdomain: true, status: true, plan: true, stripeCustomerId: true, stripeSubscriptionId: true, createdAt: true } });
console.log(JSON.stringify(rows));
console.log("tenants with subscription id:", await prisma.tenant.count({ where: { stripeSubscriptionId: { not: null } } }), "| active:", await prisma.tenant.count({ where: { status: "active" } }));
if (process.argv[2] === "purge") {
  const { purgeTenant } = await import("../../tests/helpers/r12i.mts");
  for (const r of rows) await purgeTenant(r.id).catch((e) => console.error("purge failed", String(e).slice(0, 150)));
  console.log("leftover", await prisma.tenant.count({ where: { OR: [{ subdomain: { startsWith: "aaud" } }, { name: { startsWith: "Audit A " } }] } }));
}
await prisma.$disconnect();
