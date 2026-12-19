// Audit B-04 (grandfather-expiry Stripe sync must be retried) and B-05 (plan price notice: no silent cap, retry-safe idempotency key).
// Fake clock (now = mid-2021) so ONLY this throwaway tenant (locked 2020-01-01) is an expiry candidate; no real tenant is touched.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-billing-jobs-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { runGrandfatherExpiry } = await import("../../lib/billing/jobs");
const { notifyGrandfatheredTenants } = await import("../../lib/billing/plan-price-notify");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

const T = await createTenant(`sab-job-${run}`, "standard", `sab job ${run}`);
try {
  await prisma.tenant.update({ where: { id: T }, data: { priceLockedAt: new Date("2020-01-01T00:00:00Z"), lockedPriceMinor: 1 } });
  const NOW = new Date("2021-06-01T00:00:00Z");
  const notices: unknown[] = [];
  let syncCalls = 0;
  let syncOk = false;
  const deps = {
    now: () => NOW,
    notify: (async (p: unknown) => { notices.push(p); }) as never,
    syncStripe: async () => { syncCalls++; if (!syncOk) throw new Error("stripe timeout"); },
  };
  const r1 = await runGrandfatherExpiry(deps);
  const row1 = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { priceLockedAt: true } });
  check("run 1: Stripe sync failed -> tenant NOT re-locked, failure counted", r1.relocked === 0 && r1.syncFailed === 1 && row1.priceLockedAt!.getTime() === new Date("2020-01-01T00:00:00Z").getTime(), JSON.stringify(r1));
  check("run 1: no price-change email for an un-synced tenant", notices.length === 0);
  syncOk = true;
  const r2 = await runGrandfatherExpiry(deps);
  check("run 2 (retry): re-locked once after successful sync", r2.relocked === 1 && r2.syncFailed === 0 && syncCalls === 2, JSON.stringify(r2));
  const r3 = await runGrandfatherExpiry(deps);
  check("run 3 (replay): nothing to do, no extra sync", r3.relocked === 0 && syncCalls === 2, JSON.stringify(r3));
  check("exactly one notice (price changed)", notices.length === 1, `n=${notices.length}`);

  // B-05: idempotency key is deterministic per (tier, price, tenant); notify pages without a cap.
  await prisma.tenant.update({ where: { id: T }, data: { priceLockedAt: new Date(), lockedPriceMinor: 4242, ownerEmail: `own@sab-job-${run}.example.test` } });
  const keys: string[] = [];
  const send = (async (p: { idempotencyKey?: string }) => { keys.push(p.idempotencyKey ?? ""); }) as never;
  await notifyGrandfatheredTenants("standard", 5000, send);
  await notifyGrandfatheredTenants("standard", 5000, send);
  const mine = keys.filter((k) => k.endsWith(`:${T}`));
  check("notice carries a deterministic idempotency key (same on replay)", mine.length === 2 && mine[0] === mine[1] && mine[0] === `plan-price-notice:standard:5000:${T}`, mine.join("|"));
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
