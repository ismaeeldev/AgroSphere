// Audit B TTFB profile (no browser): times the data layer of /super-admin/tenants[/id] as it was (sequential awaits) vs now (parallel), against the
// real Neon DB with ONE throwaway tenant. Reads only (each batched helper writes its own platform-read audit row, exactly as the pages do).
// Run: npx tsx --env-file=.env.local scripts/ops/profile-tenant-pages.mts
import { createTenant, purgeTenant } from "../../tests/helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const { getOrderVolumesForTenants, getLastActiveForTenants, getDisputeRatesForTenants } = await import("../../lib/order-volume");
const { getTenantUsage } = await import("../../lib/billing/metering");
const actor = { id: null, name: "profile-script" };
const T = await createTenant(`prof-${Date.now().toString(36)}`, "standard", "profile tenant");
const ms = async (fn: () => Promise<unknown>) => { const t = performance.now(); await fn(); return Math.round(performance.now() - t); };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const detailOld = async () => {
  await prisma.tenant.findUnique({ where: { id: T } });
  await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: T, action: "tenant_approved" }, select: { metadata: true } }));
  await getOrderVolumesForTenants([T], actor);
  await getDisputeRatesForTenants([T], actor);
  await Promise.all([getTenantUsage(T), getLastActiveForTenants([T], actor), prisma.platformInvoice.count({ where: { tenantId: T, status: "open" } })]);
};
const detailNew = async () => {
  await prisma.tenant.findUnique({ where: { id: T } });
  await Promise.all([
    withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: T, action: "tenant_approved" }, select: { metadata: true } })),
    getOrderVolumesForTenants([T], actor), getDisputeRatesForTenants([T], actor), getTenantUsage(T), getLastActiveForTenants([T], actor),
    prisma.platformInvoice.count({ where: { tenantId: T, status: "open" } }),
  ]);
};
const listOld = async () => {
  await prisma.tenant.count();
  await prisma.tenant.findMany({ take: 25, orderBy: { createdAt: "desc" } });
  await getOrderVolumesForTenants([T], actor);
  await getLastActiveForTenants([T], actor);
};
const listNew = async () => {
  await Promise.all([prisma.tenant.count(), prisma.tenant.findMany({ take: 25, orderBy: { createdAt: "desc" } })]);
  await Promise.all([getOrderVolumesForTenants([T], actor), getLastActiveForTenants([T], actor)]);
};
try {
  await detailNew(); await listNew(); // warm connections / query plans
  const N = 5;
  const res: Record<string, number[]> = { "detail old (sequential)": [], "detail new (parallel)": [], "list old (sequential)": [], "list new (parallel)": [] };
  for (let i = 0; i < N; i++) {
    res["detail old (sequential)"].push(await ms(detailOld));
    res["detail new (parallel)"].push(await ms(detailNew));
    res["list old (sequential)"].push(await ms(listOld));
    res["list new (parallel)"].push(await ms(listNew));
  }
  for (const [k, v] of Object.entries(res)) console.log(`${k.padEnd(26)} median ${median(v)} ms   runs ${v.join(", ")}`);
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
