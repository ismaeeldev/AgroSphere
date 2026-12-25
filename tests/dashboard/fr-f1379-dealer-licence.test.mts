// F-1379/F-1112 (pure + static): dealer licence line, expiry rule, validation, footer/invoice wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dealerLicenceLine, dealerLicenceExpired } from "../../lib/store-policies/dealer-licence";
import { parsePolicyInput, EMPTY_POLICIES } from "../../lib/store-policies/shared";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("line and expiry", () => {
  assert.equal(dealerLicenceLine({ no: "PD/2024/77", issuer: "State Agri Dept", expiry: "2027-03-31" }), "Dealer licence PD/2024/77, issued by State Agri Dept, valid until 2027-03-31");
  assert.equal(dealerLicenceLine({ no: " ", issuer: "x", expiry: null }), null);
  const now = new Date("2026-11-22T10:00:00Z");
  assert.equal(dealerLicenceExpired("2026-11-21", now), true);
  assert.equal(dealerLicenceExpired("2026-11-22", now), false);
  assert.equal(dealerLicenceExpired(null, now), false);
});
test("settings validation", () => {
  const ok = parsePolicyInput({ ...EMPTY_POLICIES, dealerLicenceNo: "PD/2024/77", dealerLicenceIssuer: "Dept", dealerLicenceExpiry: "2027-03-31" });
  assert.ok(ok.ok && ok.data.dealerLicenceExpiry === "2027-03-31");
  const noNo = parsePolicyInput({ ...EMPTY_POLICIES, dealerLicenceExpiry: "2027-03-31" });
  assert.ok(!noNo.ok && noNo.field === "dealerLicenceNo");
  const badDate = parsePolicyInput({ ...EMPTY_POLICIES, dealerLicenceNo: "A1", dealerLicenceExpiry: "31/03/2027" });
  assert.ok(!badDate.ok && badDate.field === "dealerLicenceExpiry");
  const badNo = parsePolicyInput({ ...EMPTY_POLICIES, dealerLicenceNo: "<b>" });
  assert.ok(!badNo.ok && badNo.field === "dealerLicenceNo");
});
test("footer, invoice and sale blocks are wired", () => {
  assert.ok(read("../../components/storefront/layout/StorefrontFooter.tsx").includes("footer-dealer-licence"));
  assert.ok(read("../../app/(storefront)/layout.tsx").includes("dealerLicence={chrome.dealerLicence}"));
  assert.ok(read("../../lib/orders/invoice-pdf.ts").includes("sellerDealerLicence"));
  assert.ok(read("../../lib/checkout/cart.ts").includes("licenceExpired && it.product.regulatoryClass"));
  assert.ok(read("../../lib/storefront/product-actions.ts").includes("dealerLicenceExpired(t?.dealerLicenceExpiry)"));
});
