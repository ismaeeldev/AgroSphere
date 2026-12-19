// SF1 perf: in-process tenant L1 + layout/catalog structure. Run: npx tsx --env-file=.env.local tests/storefront/sf1-perf-cache.test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { getCachedTenant, invalidateTenantCache } = await import("../../lib/tenant-cache");
const { prisma } = await import("../../lib/prisma");

const a = await getCachedTenant("demo");
assert.ok(a, "demo tenant resolves");
const t0 = performance.now();
const b = await getCachedTenant("demo");
const warm = performance.now() - t0;
assert.deepEqual(b, a);
assert.ok(warm < 20, `second lookup is served in-process (${warm.toFixed(1)} ms)`);
console.log("ok  L1 hit", warm.toFixed(2), "ms");

assert.equal(await getCachedTenant("zz-no-such-sf1-tenant"), null);
assert.equal(await getCachedTenant("zz-no-such-sf1-tenant"), null);
console.log("ok  unknown subdomain stays a miss (never cached)");

const other = await prisma.tenant.findFirst({ where: { subdomain: { not: "demo" }, deletedAt: null }, select: { subdomain: true, id: true } });
if (other) {
  const o = await getCachedTenant(other.subdomain);
  assert.equal(o?.tenantId, other.id);
  assert.notEqual(o?.tenantId, a!.tenantId);
  console.log("ok  entries are per subdomain (no cross-tenant leakage)");
}

await invalidateTenantCache("demo");
const t1 = performance.now();
const c = await getCachedTenant("demo");
assert.deepEqual(c, a);
assert.ok(performance.now() - t1 > 5, "invalidate drops the local entry (next lookup goes to Redis/DB)");
console.log("ok  invalidateTenantCache clears L1");

const layout = readFileSync("app/(storefront)/layout.tsx", "utf8");
assert.match(layout, /Promise\.all\(\[[^\]]*cartCountPromise/s, "cart badge read runs in the layout's parallel group");
const gate = readFileSync("lib/ai/chat/storefront-gate.ts", "utf8");
assert.match(gate, /unstable_cache/);
assert.match(gate, /\["chat-persona-name", tenantId\]/, "persona cache key carries the tenant id");
assert.match(readFileSync("app/api/dashboard/ai/settings/route.ts", "utf8"), /expireChatPersonaCache\(guard\.tenantId\)/, "saving the persona expires the cache");
console.log("ok  structure");
await prisma.$disconnect();
process.exit(0);
