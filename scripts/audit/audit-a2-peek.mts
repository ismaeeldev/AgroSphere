// DEV-ONLY (audit A2): leftover check + audit rows (platform context) for the live run.  npx tsx --env-file=.env.local scripts/audit/audit-a2-peek.mts [purge]
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const rows = await prisma.tenant.findMany({ where: { OR: [{ subdomain: { startsWith: "a2" } }, { subdomain: { startsWith: "rejected-" }, name: "A2 Live Farm" }] }, select: { id: true, subdomain: true, status: true } });
console.log("tenants", JSON.stringify(rows));
if (process.argv[2] === "purge") { const { purgeTenant } = await import("../../tests/helpers/r12i.mts"); for (const r of rows) await purgeTenant(r.id).catch((e) => console.error("purge fail", String(e).slice(0, 100))); }
const au = await withPlatformContext((tx) => tx.auditLog.groupBy({ by: ["action"], where: { createdAt: { gt: new Date(Date.now() - 60 * 60_000) } }, _count: true }));
console.log("audit(last 60 min, platform-scope)", JSON.stringify(au.map((a) => `${a.action}:${a._count}`)));
const acc = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "tenant_terms_accepted", createdAt: { gt: new Date(Date.now() - 60 * 60_000) } }, select: { metadata: true }, take: 2 }));
console.log("terms acceptance", JSON.stringify(acc.map((a) => a.metadata)));
await prisma.$disconnect(); process.exit(0);
