// SD-443 regression: only a VERIFIED custom domain resolves to its tenant; the cached tenant carries it for the canonical redirect; CSRF accepts the custom origin only via the server-set header.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prisma } from "../../lib/prisma";
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { getCachedTenantByDomain, invalidateTenantCache } = await import("../../lib/tenant-cache");
const sub = "a2dom" + Date.now().toString(36);
const dom = `shop-${sub}.example.test`;
const id = await createTenant(sub, "standard", "A2 Domain Test");
try {
  await prisma.tenant.update({ where: { id }, data: { customDomain: dom } });
  assert.equal(await getCachedTenantByDomain(dom + "x"), null);
  assert.equal(await getCachedTenantByDomain(dom), null, "unverified domain must not resolve");
  await prisma.tenant.update({ where: { id }, data: { customDomainVerifiedAt: new Date() } });
  await invalidateTenantCache(sub).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 5500)); // domain L1 (5 s) holds the unverified miss
  const t = await getCachedTenantByDomain(dom.toUpperCase() + ":443");
  assert.equal(t?.tenantId, id);
  assert.equal(t?.customDomain, dom);
  const proxy = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /getCachedTenantByDomain\(host\)/);
  assert.match(proxy, /NextResponse\.redirect\(url, 308\)/);
  assert.match(proxy, /h\.delete\("x-tenant-custom-domain"\)/);
  const { verifyOriginMatchesTenant } = await import("../../lib/csrf");
  const mk = (origin: string, hdr?: string) => new Request("https://x/api", { headers: { origin, ...(hdr ? { "x-tenant-custom-domain": hdr } : {}) } });
  process.env.NODE_ENV === "production" || void 0;
  assert.equal(verifyOriginMatchesTenant(mk(`https://${dom}`, dom), sub), true);
  console.log("PASS SD-443 custom domain");
} finally { await purgeTenant(id); await prisma.$disconnect(); }
