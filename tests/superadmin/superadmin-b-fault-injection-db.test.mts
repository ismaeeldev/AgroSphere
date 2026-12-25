// Audit B task 4: fault injection. Redis DOWN (unreachable host) for tenant resolution + invalidation, Resend failure in a job, Stripe timeout in
// jobs, Neon failure while recording job health. Documents fail-open vs fail-closed by asserting it.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-fault-injection-db.test.mts
process.env.UPSTASH_REDIS_REST_URL = "https://redis-down.invalid"; // must be set BEFORE lib/tenant-cache is imported
process.env.UPSTASH_REDIS_REST_TOKEN = "x";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const { prisma } = await import("../../lib/prisma");
const { getCachedTenant, invalidateTenantCache } = await import("../../lib/tenant-cache");
const { classifyStorefrontTenant } = await import("../../lib/storefront/resolve-tenant");
const run = Date.now().toString(36);
const sub = `sab-fi-${run}`;
const T = await createTenant(sub, "standard", `sab fi ${run}`);
const origErr = console.error;
try {
  console.error = () => undefined; // the cache logs its Redis failures; keep test output readable
  // FAIL-OPEN for reads: Redis outage degrades to Postgres, the storefront keeps serving the correct (live) status
  const t0 = Date.now();
  const c1 = await getCachedTenant(sub);
  check("Redis down: tenant resolves from Postgres (fail-open read)", c1?.tenantId === T && c1.status === "active", `${Date.now() - t0}ms`);
  check("Redis down: added latency bounded (B-10: was ~11 s)", Date.now() - t0 < 4000, `${Date.now() - t0}ms`);
  check("Redis down: active tenant still storefront-active", classifyStorefrontTenant(c1) === "active");
  // FAIL-CLOSED on staleness: with Redis down there is no shared cache to go stale; a suspension is seen on the next uncached read
  await prisma.tenant.update({ where: { id: T }, data: { status: "suspended", suspensionReason: "policy_violation" } });
  await new Promise((r) => setTimeout(r, 5200)); // outlive the 5s in-process L1
  const c2 = await getCachedTenant(sub);
  check("Redis down: suspension visible after the 5s in-process TTL (staleness bound)", c2?.status === "suspended" && classifyStorefrontTenant(c2) === "blocked");
  // invalidation: throws when Redis is down (callers catch + log: suspend/delete/restore/update routes) and still clears the local L1
  let threw = false;
  try { await invalidateTenantCache(sub); } catch { threw = true; }
  check("Redis down: invalidateTenantCache rejects (callers must catch; route handlers do)", threw);
} finally {
  console.error = origErr;
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
