// Audit C - products / categories API robustness probes (real Neon, ONE throwaway tenant, purged at the end).
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-products-probe-db.test.mts
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const sub = `auditc-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const products = await import("../../app/api/dashboard/products/route");
const categories = await import("../../app/api/dashboard/categories/route");

const T = await createTenant(sub, "business", `auditc ${run}`);
const OWNER = `auditc_owner_${run}`;
let failures = 0;
const results: string[] = [];
const check = (name: string, cond: boolean, detail = "") => {
  results.push(`${cond ? "ok  " : "FAIL"} - ${name}${detail ? `  [${detail}]` : ""}`);
  if (!cond) failures++;
};
try {
  await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "auditc owner", email: `${OWNER}@example.test`, passwordHash: "x" } });
  });
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  const base = { tenantId: T, subdomain: sub };
  const cat = await call(categories, { ...base, method: "POST", body: { name: "Cat A", icon: "Leaf" } });
  const icons = (await import("../../lib/category-icons")).CATEGORY_ICON_NAME_LIST;
  const catR = cat.status === 201 ? cat : await call(categories, { ...base, method: "POST", body: { name: "Cat A", icon: icons[0] } });
  const categoryId = (catR.json as { category: { id: string } }).category.id;
  const desc = Array.from({ length: 25 }, (_, i) => `word${i}`).join(" ");
  const img = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${T}/products/x.png`;
  const mk = (over: Record<string, unknown> = {}) => ({ name: "P", description: desc, categoryId, price: 10, currency: "USD", images: [img], stock: 5, regulatoryClass: "general_use", ...over });
  const post = (body: unknown) => call(products, { ...base, method: "POST", body });

  // payload hardening
  for (const [label, over] of [
    ["null byte in name", { name: "a\u0000b" }],
    ["null byte in description", { description: desc + "\u0000" }],
    ["null byte in sku", { sku: "A\u0000B" }],
    ["emoji/RTL name", { name: "سماد 🌱 ‮evil" }],
    ["html name", { name: "<script>alert(1)</script>" }],
    ["sql name", { name: "'; DROP TABLE \"Product\";--" }],
    ["stock null", { stock: null }],
    ["stock empty string", { stock: "" }],
    ["stock true", { stock: true }],
    ["stock 1.5", { stock: 1.5 }],
    ["price string 1e3", { price: "1e3" }],
    ["price 0.001", { price: 0.001 }],
    ["price -1", { price: -1 }],
    ["lowStockThreshold empty string", { lowStockThreshold: "" }],
    ["extra fields", { id: "evil", tenantId: "other", archivedAt: new Date().toISOString(), rating: 5 }],
    ["image non-cloudinary host", { images: ["https://evil.example.com/track.png"] }],
    ["image other tenant folder", { images: [`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/OTHERTENANT/products/x.png`] }],
    ["1MB name", { name: "x".repeat(1_000_000) }],
  ] as const) {
    const r = await post(mk({ ...over, sku: (over as { sku?: string }).sku ?? `S-${Math.random().toString(36).slice(2, 8)}` }));
    results.push(`info - ${label}: ${r.status} ${r.json.error ?? ""} ${(r.json.message ?? "").toString().slice(0, 60)}`);
    if (r.status >= 500) check(`${label} must not 500`, false, String(r.status));
    if (/^null byte/.test(label)) check(`C-003 ${label} -> 400`, r.status === 400, String(r.status));
    if (/^stock (null|empty|true)|lowStockThreshold empty/.test(label)) check(`C-004 ${label} -> 400 (no silent coercion)`, r.status === 400, String(r.status));
    if (/^(emoji|html|sql)/.test(label)) check(`${label} stored verbatim (output escaping is the renderer's job)`, r.status === 201, String(r.status));
  }
  // image host / tenant-folder ownership (C-002)
  {
    const r = await post(mk({ sku: "IMG-EXT", images: ["https://evil.example.com/track.png"] }));
    check("C-002 product image must be this tenant's Cloudinary asset (external host rejected)", r.status === 400, String(r.status));
    const r2 = await post(mk({ sku: "IMG-OTHER", images: [`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/OTHERTENANT/products/x.png`] }));
    check("C-002 other tenant's asset rejected", r2.status === 400, String(r2.status));
    const r3 = await post(mk({ sku: "IMG-OK" }));
    check("own tenant asset accepted", r3.status === 201, String(r3.status));
  }
  // concurrency: 20 parallel creates, same SKU differing only by case/space
  {
    const skus = Array.from({ length: 20 }, (_, i) => (i % 2 ? ` par-sku ` : `PAR-SKU`));
    const rs = await Promise.all(skus.map((s, i) => post(mk({ name: `Par ${i}`, sku: s }))));
    const created = rs.filter((r) => r.status === 201).length;
    const dup = rs.filter((r) => r.status === 409).length;
    const rows = await withTenantContext(T, (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "Product" WHERE "tenantId"=${T} AND lower(btrim("sku"))='par-sku'`);
    check("20 parallel same-SKU creates -> exactly 1 row", Number(rows[0].n) === 1 && created === 1 && dup === 19, `created=${created} dup=${dup} other=${rs.length - created - dup} rows=${rows[0].n}`);
  }
  // concurrency: 20 parallel categories same name
  {
    const names = Array.from({ length: 20 }, (_, i) => (i % 3 === 0 ? "Parallel Cat" : i % 3 === 1 ? "parallel  cat" : " PARALLEL CAT "));
    const rs = await Promise.all(names.map((n) => call(categories, { ...base, method: "POST", body: { name: n, icon: icons[0] } })));
    const created = rs.filter((r) => r.status === 201).length;
    const rows = await withTenantContext(T, (tx) => tx.category.count({ where: { tenantId: T, name: { contains: "parallel", mode: "insensitive" } } }));
    check("20 parallel same-name categories -> exactly 1", created === 1 && rows === 1, `created=${created} rows=${rows} statuses=${[...new Set(rs.map((r) => r.status))]}`);
  }
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
console.log(results.join("\n"));
if (failures) {
  console.error(`${failures} FAILED`);
  process.exit(1);
}
console.log("all passed");
