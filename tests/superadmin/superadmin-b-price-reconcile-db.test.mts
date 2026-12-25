// Audit B-09 + billing money rules: proration in integer minor units (property test), subscription price drift repair with effective price
// (list / grandfather lock / custom override). The injected updatePrice only RECORDS (no Stripe, no DB mutation of other tenants).
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-price-reconcile-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prorationMinor } = await import("../../lib/billing/plan-change");
const { runPriceReconcile } = await import("../../lib/billing/price-reconcile");
const { prisma } = await import("../../lib/prisma");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

// --- proration: always an integer; equals round(new*f)-round(old*f); zero at period end; full difference at period start; clamped
const s = new Date("2026-01-01T00:00:00Z");
const e = new Date("2026-01-31T00:00:00Z");
let allInt = true, sums = true, seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
for (let i = 0; i < 2000; i++) {
  const o = Math.floor(rnd() * 20000), n = Math.floor(rnd() * 20000);
  const now = new Date(s.getTime() + Math.floor(rnd() * (e.getTime() - s.getTime())));
  const p = prorationMinor(o, n, s, e, now);
  if (!Number.isInteger(p)) allInt = false;
  const f = (e.getTime() - now.getTime()) / (e.getTime() - s.getTime());
  if (p !== Math.round(n * f) - Math.round(o * f)) sums = false;
}
check("proration always integer minor units (2000 random cases)", allInt);
check("proration = round(new*f) - round(old*f), credit and charge sum exactly", sums);
check("proration boundaries", prorationMinor(1000, 3000, s, e, e) === 0 && prorationMinor(1000, 3000, s, e, s) === 2000 && prorationMinor(1000, 3000, s, e, new Date(s.getTime() - 9e9)) === 2000 && prorationMinor(1000, 3000, s, e, new Date(e.getTime() + 9e9)) === 0);
check("degenerate period -> 0, never NaN", prorationMinor(1000, 3000, s, s, s) === 0 && prorationMinor(1, 1, e, s, s) === 0);
check("downgrade proration is a credit (negative)", prorationMinor(3000, 1000, s, e, new Date(s.getTime() + 10 * 86_400_000)) < 0);

// --- reconcile
const run = Date.now().toString(36);
const T = await createTenant(`sab-pr-${run}`, "standard", `sab pr ${run}`);
try {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { tier: "standard" }, select: { listPrice: true } });
  const list = Math.round(Number(plan.listPrice) * 100);
  const sub = `sub_sab_pr_${run}`;
  await prisma.tenant.update({ where: { id: T }, data: { stripeSubscriptionId: sub } });
  const seen: Record<string, number> = {};
  const deps = { now: () => new Date(), updatePrice: async (id: string, minor: number) => { seen[id] = minor; } };
  await runPriceReconcile(deps);
  check("unlocked tenant -> list price", seen[sub] === list, `${seen[sub]} vs ${list}`);
  await prisma.tenant.update({ where: { id: T }, data: { priceLockedAt: new Date(), lockedPriceMinor: 1234 } });
  await runPriceReconcile(deps);
  check("grandfathered tenant -> locked price", seen[sub] === 1234, String(seen[sub]));
  await prisma.tenant.update({ where: { id: T }, data: { priceLockedAt: new Date("2020-01-01"), lockedPriceMinor: 1234 } });
  await runPriceReconcile(deps);
  check("expired lock -> list price", seen[sub] === list, String(seen[sub]));
  await prisma.tenant.update({ where: { id: T }, data: { customPriceOverride: 12.34, customPriceOverrideReason: "negotiated" } });
  await runPriceReconcile(deps);
  check("custom override wins, converted to integer minor units", seen[sub] === 1234, String(seen[sub]));
  const r = await runPriceReconcile({ ...deps, updatePrice: async () => { throw new Error("stripe timeout"); } });
  check("Stripe failure is counted (job throws -> Inngest retry), never silent", r.failed >= 1);
  await prisma.tenant.update({ where: { id: T }, data: { status: "cancelled" } });
  delete seen[sub];
  await runPriceReconcile(deps);
  check("cancelled tenant is not reconciled", seen[sub] === undefined);
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
