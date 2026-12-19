// F-2182: a restricted-use product without its approved label is not listed in the catalog (and so not in search or the sitemap). Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("restricted product without a label is hidden from the catalog listing; with its label it shows", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getCatalogPage, parseCatalogQuery } = await import("../../lib/storefront/catalog");
  const fx = await seedTenant("standard", [10, 20], [100, 100]);
  try {
    const [p0, p1] = fx.products;
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p1.id }, data: { regulatoryClass: "restricted_use", approvedLabelUrl: null } as never }));
    const ids = async () => (await getCatalogPage(fx.T, parseCatalogQuery({}))).products.map((p) => p.id);
    const without = await ids();
    assert.ok(without.includes(p0.id));
    assert.ok(!without.includes(p1.id), "no label: not listed");

    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p1.id }, data: { approvedLabelUrl: `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${fx.T}/label.pdf` } as never }));
    assert.ok((await ids()).includes(p1.id), "with a label: listed again");
  } finally {
    await purgeTenant(fx.T);
  }
});
