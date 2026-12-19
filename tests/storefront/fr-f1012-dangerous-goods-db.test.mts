// F-1012/F-1734: dangerous-goods flag is saved, printed on the packing slip and shown on the product page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
const { renderPackingSlipPdf } = await import("../../lib/orders/packing-slip-pdf");
const { productBaseSchema } = await import("../../lib/product-validation");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("slip flags the line", () => {
  const raw = renderPackingSlipPdf({ orderId: "ord_abcdef123456", createdAt: "2026-11-20T10:00:00Z", tenantName: "G", primaryColor: "#1B5E20", supportEmail: null, customerName: "S", shippingAddress: { fullName: "S", line1: "1 Rd", city: "T", country: "KE" }, lines: [{ name: "Acid X", quantity: 1, dangerous: true }, { name: "Seeds", quantity: 2 }] }).toString("latin1");
  let t = ""; for (const m of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) for (const h of inflateSync(Buffer.from(m[1], "latin1")).toString("latin1").matchAll(/<([0-9a-f]*)> Tj/g)) t += Buffer.from(h[1], "hex").toString("latin1") + "|";
  assert.ok(t.includes("Acid X [DANGEROUS GOODS]") && !t.includes("Seeds [DANGEROUS"));
});
test("schema default false; saved; form and page wired", () => {
  assert.equal(productBaseSchema.shape.dangerousGoods.parse(undefined), false);
  assert.ok(read("../../lib/product-create.ts").includes("dangerousGoods: input.dangerousGoods === true"));
  assert.ok(read("../../app/api/dashboard/products/[id]/route.ts").includes("dangerousGoods: input.dangerousGoods === true"));
  assert.ok(read("../../components/dashboard/products/ProductFormClient.tsx").includes("Dangerous goods (hazardous to carry)"));
  assert.ok(read("../../app/(storefront)/products/[id]/page.tsx").includes("Dangerous goods: delivered only by carriers"));
  assert.ok(read("../../lib/orders/packing-slip-document.ts").includes("dangerous: i.product.dangerousGoods"));
});
