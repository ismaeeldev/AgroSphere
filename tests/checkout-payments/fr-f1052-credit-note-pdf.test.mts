// F-1052 regression (pure, no DB): the credit note PDF carries its own number, the corrected invoice, the seller's legal identity and the buyer's,
// a pro-rata tax part, and the routes/UI/settings are wired. Run with the fast suite (npm test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { renderCreditNotePdf, creditNoteTaxPart, type CreditNoteData } from "../../lib/orders/credit-note-pdf";
import { parsePolicyInput, EMPTY_POLICIES } from "../../lib/store-policies/shared";

const base: CreditNoteData = {
  number: 7, createdAt: "2026-11-20T10:00:00.000Z", currency: "USD", amount: 11, cumulativeRefunded: 11, orderId: "ord_abcdef123456",
  invoiceNumber: 42, orderTotal: 110, orderTax: 10, tenantName: "Green Farm", primaryColor: "#1B5E20", supportEmail: "help@greenfarm.test",
  sellerLegalName: "Green Farm Supplies Pty Ltd", sellerLegalAddress: "12 Orchard Road\nSpringfield 4000", sellerTaxId: "ABN 12 345 678 901",
  customerName: "Sam Buyer", customerEmail: "sam@buyer.test", customerTaxId: "GB123456789",
};
function text(d: CreditNoteData): string {
  // all text runs of all flate streams (hex strings), decoded as latin1
  const raw = renderCreditNotePdf(d).toString("latin1");
  let out = "";
  for (const m of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    const c = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    for (const h of c.matchAll(/<([0-9a-f]*)> Tj/g)) out += Buffer.from(h[1], "hex").toString("latin1") + "|";
  }
  return out;
}
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("F-1052 credit note PDF", () => {
  it("renders a valid PDF with number, invoice reference, seller legal block, buyer and amounts", () => {
    const buf = renderCreditNotePdf(base);
    assert.equal(buf.subarray(0, 5).toString("latin1"), "%PDF-");
    const t = text(base);
    for (const s of ["CREDIT NOTE", "CN-000007", "Corrects invoice: ", "Green Farm Supplies Pty Ltd", "12 Orchard Road", "ABN 12 345 678 901", "Sam Buyer", "sam@buyer.test", "GB123456789", "USD 11.00", "USD 1.00", "Tax credited"]) {
      assert.ok(t.includes(s), `PDF should contain ${s}`);
    }
  });

  it("falls back to the store name and omits tax lines for an untaxed order or a missing invoice", () => {
    const t = text({ ...base, sellerLegalName: undefined, sellerLegalAddress: undefined, sellerTaxId: undefined, invoiceNumber: undefined, orderTax: 0, customerTaxId: undefined });
    assert.ok(t.includes("Green Farm"));
    assert.ok(!t.includes("Tax credited"));
    assert.ok(t.includes("Corrects: order payment"));
    assert.ok(!t.includes("Tax ID"));
  });

  it("tax part is the pro-rata share to the cent and never exceeds the order tax", () => {
    assert.equal(creditNoteTaxPart(11, 110, 10), 1);
    assert.equal(creditNoteTaxPart(110, 110, 10), 10);
    assert.equal(creditNoteTaxPart(5, 20, 0), 0);
    assert.equal(creditNoteTaxPart(5, 0, 3), 0);
    assert.ok(creditNoteTaxPart(1000, 110, 10) <= 10);
  });

  it("legal name and address are validated store settings", () => {
    const ok = parsePolicyInput({ ...EMPTY_POLICIES, legalName: "Acme Ltd", legalAddress: "1 High St\nTown" });
    assert.ok(ok.ok && ok.data.legalName === "Acme Ltd" && ok.data.legalAddress === "1 High St\nTown");
    const bad = parsePolicyInput({ ...EMPTY_POLICIES, legalName: "x".repeat(121) });
    assert.ok(!bad.ok && bad.field === "legalName");
    const bad2 = parsePolicyInput({ ...EMPTY_POLICIES, legalAddress: "x".repeat(301) });
    assert.ok(!bad2.ok && bad2.field === "legalAddress");
  });

  it("both download routes are authenticated, tenant/customer scoped and the pages link to them", () => {
    const dash = read("../../app/api/dashboard/orders/[id]/credit-notes/[number]/route.ts");
    assert.ok(dash.includes("guardOrdersRoute") && dash.includes("guard.tenantId") && !dash.includes("customerId"));
    const sf = read("../../app/api/storefront/profile/orders/[id]/credit-notes/[number]/route.ts");
    assert.ok(sf.includes("resolveCustomerCaller") && sf.includes("customerId: resolved.caller.customer.id"));
    const doc = read("../../lib/orders/credit-note-document.ts");
    assert.ok(doc.includes("private, no-store") && doc.includes("application/pdf") && doc.includes("withTenantContext"));
    assert.ok(read("../../app/(storefront)/profile/orders/[id]/page.tsx").includes("/credit-notes/"));
    assert.ok(read("../../components/dashboard/orders/OrderDetailClient.tsx").includes("/credit-notes/"));
  });
});
