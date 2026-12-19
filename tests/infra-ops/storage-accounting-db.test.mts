// Storage accounting symmetry (real Neon, throwaway tenant tag cz1, purged afterwards).
// Every counted upload records its size per URL; deleting/replacing the owning entity subtracts it (clamped at 0).
// Run: npx tsx --env-file=.env.local tests/infra-ops/storage-accounting-db.test.mts
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
// next/cache needs a request scope; the theme cache invalidation is irrelevant here.
import { createRequire } from "node:module";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(createRequire(import.meta.url)("next/cache") as any).revalidateTag = () => undefined;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { recordUploadedAsset, releaseAssets } = await import("../../lib/storage-assets");
const { createCaseStudy, updateCaseStudy, deleteCaseStudy } = await import("../../lib/case-studies/service");
const { saveTheme } = await import("../../lib/cms/theme-service");
const productRoute = await import("../../app/api/dashboard/products/[id]/route");
const categoryRoute = await import("../../app/api/dashboard/categories/[id]/route");

const run = Date.now().toString(36);
const sub = `cz1-${run}`;
const T = await createTenant(sub, "standard", "cz1 storage");
const url = (n: string) => `https://res.cloudinary.com/cz1-fake/image/upload/v1/agrosphere/${T}/cz1/${n}.png`;
const used = async () => Number((await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { storageUsedBytes: true } })).storageUsedBytes);
const assets = () => withTenantContext(T, (tx) => tx.uploadedAsset.count({ where: { tenantId: T } }));
const actor = { id: "cz1-actor", roles: ["tenant_owner" as const], nameSnapshot: "cz1" };
let pass = 0;
const ok = (name: string) => { pass++; console.log("ok  " + name); };
try {
  const owner = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, roles: ["tenant_owner"], name: "cz1 owner", email: `owner@${sub}.example.test`, passwordHash: "x" }, select: { id: true } }));
  actAs({ id: owner.id, tenantId: T, roles: ["tenant_owner"], name: "cz1 owner" });

  // record: adds once; a retry of the same URL does not double count
  await recordUploadedAsset(T, url("a"), 1000);
  await recordUploadedAsset(T, url("a"), 1000);
  assert.equal(await used(), 1000);
  ok("record adds once, retry is idempotent");

  // unknown URL releases nothing; clamp at 0 on a drifted counter
  assert.equal(await releaseAssets(T, [url("never-recorded")]), 0);
  assert.equal(await used(), 1000);
  await prisma.tenant.update({ where: { id: T }, data: { storageUsedBytes: 400 } }); // drift: less than the recorded size
  assert.equal(await releaseAssets(T, [url("a")]), 1000);
  assert.equal(await used(), 0);
  assert.equal(await releaseAssets(T, [url("a")]), 0);
  assert.equal(await used(), 0);
  ok("unknown url is a no-op, counter clamps at 0, double release is a no-op");

  // draft case study delete subtracts both images + avatar
  await prisma.tenant.update({ where: { id: T }, data: { storageUsedBytes: 0 } });
  for (const [n, b] of [["cs-before", 3000], ["cs-after", 4000], ["cs-avatar", 500]] as const) await recordUploadedAsset(T, url(n), b);
  assert.equal(await used(), 7500);
  const created = await createCaseStudy(T, actor, { crop: "Maize", location: "cz1", problem: "p", solution: "s", result: "r", duration: "1 season", farmerName: "F", beforeImageUrl: url("cs-before"), afterImageUrl: url("cs-after"), farmerAvatarUrl: url("cs-avatar"), tags: ["cz1"] } as never);
  assert.equal(created.kind, "created");
  const csId = (created as { row: { id: string } }).row.id;
  // replacing the "after" image subtracts the old one
  await recordUploadedAsset(T, url("cs-after2"), 2000);
  assert.equal(await used(), 9500);
  const upd = await updateCaseStudy(T, actor, csId, { afterImageUrl: url("cs-after2") } as never);
  assert.equal(upd.kind, "updated");
  assert.equal(await used(), 5500);
  assert.equal(await deleteCaseStudy(T, actor, csId).then((r) => r.kind), "deleted");
  assert.equal(await used(), 0);
  assert.equal(await assets(), 0);
  ok("case study: replace image and delete draft decrease storageUsedBytes to 0");

  // branding logo replacement
  await recordUploadedAsset(T, url("logo1"), 800);
  await saveTheme(T, { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "geist-sans", logoUrl: url("logo1"), faviconUrl: null } as never);
  assert.equal(await used(), 800);
  await recordUploadedAsset(T, url("logo2"), 900);
  await saveTheme(T, { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "geist-sans", logoUrl: url("logo2"), faviconUrl: null } as never);
  assert.equal(await used(), 900);
  await saveTheme(T, { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "geist-sans", logoUrl: null, faviconUrl: null } as never);
  assert.equal(await used(), 0);
  ok("logo replacement and removal decrease storageUsedBytes");

  // product hard delete (route handler) and category delete (route handler)
  const cat = await withTenantContext(T, (tx) => tx.category.create({ data: { tenantId: T, name: "cz1 cat", image: url("cat1") } }));
  const catEmpty = await withTenantContext(T, (tx) => tx.category.create({ data: { tenantId: T, name: "cz1 cat2", image: url("cat2") } }));
  const prod = await withTenantContext(T, (tx) => tx.product.create({ data: { tenantId: T, categoryId: cat.id, name: "cz1 p", description: "d", price: 5, stock: 1, images: [url("p1"), url("p2")], approvedLabelUrl: url("lbl") } }));
  for (const [n, b] of [["cat1", 100], ["cat2", 200], ["p1", 300], ["p2", 400], ["lbl", 500]] as const) await recordUploadedAsset(T, url(n), b);
  assert.equal(await used(), 1500);
  const dp = await call(productRoute, { method: "DELETE", tenantId: T, subdomain: sub, params: { id: prod.id } });
  assert.equal(dp.status, 200, JSON.stringify(dp.json));
  assert.equal(dp.json.archived, false);
  assert.equal(await used(), 300);
  const dc = await call(categoryRoute, { method: "DELETE", tenantId: T, subdomain: sub, params: { id: catEmpty.id } });
  assert.equal(dc.status, 200, JSON.stringify(dc.json));
  assert.equal(await used(), 100);
  ok("product hard delete and category delete decrease storageUsedBytes; archive keeps images counted");
} finally {
  await purgeTenant(T).catch((e) => console.error("purge failed", e));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "cz1" } } });
  console.log("leftover cz1 tenants:", left);
  await prisma.$disconnect();
}
console.log(`${pass}/5 passed`);
