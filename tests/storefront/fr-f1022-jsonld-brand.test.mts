import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProductJsonLd } from "../../lib/seo/product-jsonld";

test("F-1022 store name is the seller, never the product brand", () => {
  const [p] = buildProductJsonLd({
    origin: "https://x.example", storeName: "Green Farm Shop",
    product: { id: "p1", name: "Seed", description: "d", images: [], sku: null, categoryId: "c", categoryName: "Seeds", priceValue: "5", currency: "GBP", stock: 3, purchasable: true },
    reviews: { count: 0, average: null, items: [] },
  }) as any[];
  assert.equal(p.brand, undefined);
  assert.equal(p.offers.seller.name, "Green Farm Shop");
});
