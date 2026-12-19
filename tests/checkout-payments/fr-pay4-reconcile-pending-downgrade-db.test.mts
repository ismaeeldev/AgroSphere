// PAY-4 (payment audit 2026-12): the daily price reconcile must bill a tenant with a SCHEDULED downgrade at the target (pendingPlan) price.
// requestPlanChange lowers the Stripe price immediately and keeps Tenant.plan on the higher tier until period end; reconcile priced from
// Tenant.plan and pushed the higher price back, so the next invoice overbilled the tenant. Real Neon, THROWAWAY tenant, purged; Stripe injected.
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
const { runPriceReconcile } = await import("../../lib/billing/price-reconcile");
const { prisma } = await import("../../lib/prisma");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const run = Date.now().toString(36);
const T = await createTenant(`pay4-${run}`, "business", `pay4 ${run}`);
try {
  const plans = await prisma.plan.findMany({ select: { tier: true, listPrice: true } });
  const list = (t: string) => Math.round(Number(plans.find((p) => p.tier === t)!.listPrice) * 100);
  const sub = `sub_pay4_${run}`;
  await prisma.tenant.update({ where: { id: T }, data: { stripeSubscriptionId: sub, plan: "business", pendingPlan: "startup" } });
  const seen: Record<string, { minor: number; plan: string }> = {};
  const deps = { now: () => new Date(), updatePrice: async (id: string, minor: number, plan: string) => { seen[id] = { minor, plan }; } };
  await runPriceReconcile(deps, { afterId: null });
  check("pending downgrade is priced at the TARGET plan, not the current higher plan", seen[sub]?.minor === list("startup"), `${seen[sub]?.minor} vs startup ${list("startup")} (business ${list("business")})`);
  await prisma.tenant.update({ where: { id: T }, data: { pendingPlan: null } });
  await runPriceReconcile(deps);
  check("no pending change -> current plan price", seen[sub]?.minor === list("business"), String(seen[sub]?.minor));
} finally {
  await purgeTenant(T).catch(() => undefined);
  await prisma.$disconnect();
}
if (failed) { console.log(`${failed} FAILED`); process.exit(1); }
console.log("all ok");
