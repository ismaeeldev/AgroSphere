// F-1377 (pure/static): register columns carry date, product, lot, qty, buyer and licence; only paid orders count; route is gated and audited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerCsv, type RegisterRow } from "../../lib/orders/restricted-register";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const row: RegisterRow = { date: new Date("2026-11-20T10:00:00Z"), orderId: "ord1", orderStatus: "delivered", product: "Cypermethrin 10 EC", sku: "CY-10", lot: "L-77", quantity: 3, buyerName: "Sam Buyer", buyerEmail: "sam@x.test", licence: "LIC-123" };
test("CSV has the register columns and the row", () => {
  const csv = registerCsv([row, { ...row, lot: null, licence: null, product: "=cmd()" }], "UTC");
  const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
  assert.equal(lines[0], "Date,Order,Order status,Product,SKU,Lot / batch,Quantity,Buyer,Buyer email,Applicator licence");
  assert.equal(lines[1], "2026-11-20,ord1,delivered,Cypermethrin 10 EC,CY-10,L-77,3,Sam Buyer,sam@x.test,LIC-123");
  assert.ok(lines[2].includes("not recorded") && lines[2].includes("not provided"));
  assert.ok(!lines[2].split(",")[3].startsWith("="), "formula injection neutralised");
});
test("only paid statuses, gated route, snapshot lot at checkout", () => {
  const r = read("../../lib/orders/restricted-register.ts");
  assert.ok(!r.includes('"pending"') && !r.includes('"payment_failed"') && !r.includes('"cancelled"') && r.includes('regulatoryClass: "restricted_use"'));
  const route = read("../../app/api/dashboard/orders/restricted-register/route.ts");
  assert.ok(route.includes("guardOrdersRoute") && route.includes("writeTenantAudit") && route.includes("no-store"));
  assert.ok(read("../../lib/checkout/stripe-session.ts").includes("lotNumber: it.product.lotNumber"));
});
