// F-1336: packing slip PDF (no prices, lot, restricted flag, licence status) + route wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { renderPackingSlipPdf, type PackingSlipData } from "../../lib/orders/packing-slip-pdf";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
function text(d: PackingSlipData): string {
  const raw = renderPackingSlipPdf(d).toString("latin1"); let out = "";
  for (const m of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) { const c = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); for (const h of c.matchAll(/<([0-9a-f]*)> Tj/g)) out += Buffer.from(h[1], "hex").toString("latin1") + "|"; }
  return out;
}
const d: PackingSlipData = { orderId: "ord_abcdef123456", createdAt: "2026-11-20T10:00:00Z", tenantName: "Green Farm", primaryColor: "#1B5E20", supportEmail: "h@g.test", customerName: "Sam Buyer",
  shippingAddress: { fullName: "Sam Buyer", line1: "1 Farm Rd", city: "Springfield", country: "KE", phone: "+254700000000" }, trackingNumber: "TRK123", trackingCarrier: "DHL", licenceRef: "LIC-9", licenceVerified: false,
  lines: [{ name: "Cypermethrin 10 EC", quantity: 3, sku: "CY-10", lot: "L-77", restricted: true }, { name: "Neem oil", quantity: 1, sku: null, lot: null }] };
test("slip shows ship-to, lines, lot, restricted flag, licence status and no money", () => {
  const t = text(d);
  for (const s of ["PACKING SLIP", "Sam Buyer", "1 Farm Rd", "Cypermethrin 10 EC", "[RESTRICTED USE]", "L-77", "CY-10", "Neem oil", "LIC-9 (NOT VERIFIED)", "DHL TRK123", "Packed by"]) assert.ok(t.includes(s), s);
  assert.ok(!/\$|USD|Total|Subtotal/.test(t), "no prices on a packing slip");
});
test("many lines paginate", () => {
  const big = { ...d, lines: Array.from({ length: 120 }, (_, i) => ({ name: "Item " + i, quantity: 1 })) };
  assert.ok(text(big).includes("Page 2 of"));
});
test("route is order-staff gated, tenant-scoped and linked from the order page", () => {
  const r = read("../../app/api/dashboard/orders/[id]/packing-slip/route.ts");
  assert.ok(r.includes("guardOrdersRoute") && r.includes("guard.tenantId") && r.includes("no-store"));
  assert.ok(read("../../lib/orders/packing-slip-document.ts").includes("notIn: [\"pending\", \"payment_failed\"]"));
  assert.ok(read("../../components/dashboard/orders/OrderDetailClient.tsx").includes("/packing-slip"));
});
