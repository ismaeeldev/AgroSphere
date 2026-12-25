// F-1020/F-1327: a product tax code is validated, enforced by the database, and sent to Stripe Tax per line item (loose lines only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { buildCheckoutSessionParams } = await import("../../lib/checkout/take-rate");
const { collapseBundleLines } = await import("../../lib/bundles/shared");
const { productBaseSchema } = await import("../../lib/product-validation");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
test("collapse keeps the tax code of loose lines only", () => {
  const lines = collapseBundleLines([
    { name: "Seed", price: 10, quantity: 2, taxCode: "txcd_40000000" },
    { name: "Kit A", price: 5, quantity: 1, bundleId: "b1", bundleQuantity: 1, bundleUnitPrice: 20, bundleName: "Kit", taxCode: "txcd_99999999" },
  ]);
  assert.deepEqual(lines, [{ name: "Seed", price: 10, quantity: 2, taxCode: "txcd_40000000" }, { name: "Kit (bundle)", price: 20, quantity: 1 }]);
});
test("Stripe line items carry tax_code only when valid", () => {
  const { params } = buildCheckoutSessionParams({ order: { id: "o1", tenantId: "t1", currency: "usd", discountAmount: 0, items: [{ name: "A", price: 10, quantity: 1, taxCode: "txcd_40000000" }, { name: "B", price: 10, quantity: 1, taxCode: "bogus" }, { name: "C", price: 10, quantity: 1 }] }, connectAccountId: "acct_1", origin: "https://x.test", fingerprint: "f" });
  const pd = (params.line_items as { price_data: { product_data: { tax_code?: string } } }[]).map((l) => l.price_data.product_data.tax_code);
  assert.deepEqual(pd, ["txcd_40000000", undefined, undefined]);
});
test("schema accepts txcd_######## or empty, refuses anything else", () => {
  const f = productBaseSchema.shape.taxCode;
  assert.equal(f.parse("txcd_40000000"), "txcd_40000000");
  assert.equal(f.parse(""), null);
  assert.equal(f.parse(undefined), null);
  assert.throws(() => f.parse("40000000"));
  assert.ok(readFileSync(new URL("../../components/dashboard/products/ProductFormClient.tsx", import.meta.url), "utf8").includes("Stripe tax code"));
});
test("the database refuses a malformed code", async () => {
  const fx = await H.seedTenant("business", [10], [5]);
  try {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { taxCode: "txcd_40000000" } }));
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { taxCode: "nope" } })));
  } finally {
    await H.purgeAll(fx.T);
    await prisma.$disconnect();
  }
});
