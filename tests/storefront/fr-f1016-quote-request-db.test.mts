// F-1016: at the 999 cap the cart offers a quote; the request is filed through the real contact route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuoteMessage, isQuoteSubject, shouldOfferQuote, quoteRequestHref, parseWantedQuantity, QUOTE_PREFIX } from "../../lib/support-inbox/quote";
test("quote helpers", () => {
  assert.equal(shouldOfferQuote(998), false);
  assert.equal(shouldOfferQuote(999), true);
  assert.equal(shouldOfferQuote(1000), true);
  assert.equal(parseWantedQuantity("2500"), 2500);
  assert.equal(parseWantedQuantity("1.5"), null);
  assert.equal(parseWantedQuantity("-3"), null);
  const m = buildQuoteMessage({ product: " NPK\n50kg ", quantity: "2500", message: "For our cooperative" });
  assert.equal(m.subject, `${QUOTE_PREFIX} NPK 50kg x 2500`);
  assert.ok(m.body.startsWith("Product: NPK 50kg\nQuantity wanted: 2500\n\nFor our"));
  assert.ok(isQuoteSubject(m.subject) && !isQuoteSubject("Enquiry from Jo"));
  assert.ok(buildQuoteMessage({ product: "p".repeat(500), quantity: 5, message: "x" }).subject.length <= 150);
  assert.match(quoteRequestHref("NPK & Co", 999), /^\/\?topic=quote&product=NPK%20%26%20Co&quantity=999#contact$/);
});
test("real route stores the quote request", async () => {
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const { NextRequest } = await import("next/server");
  const { withTenantContext } = await import("../../lib/auth-db");
  const route = await import("../../app/api/storefront/contact-messages/route");
  const run = Date.now().toString(36);
  const sub = `f1016-${run}`;
  const T = await createTenant(sub, "standard", `F1016 ${run}`);
  try {
    const built = buildQuoteMessage({ product: "NPK 50kg", quantity: 2500, message: "Please quote delivered price" });
    const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
    const res = await route.POST(new NextRequest(`http://${sub}.${root}/api/storefront/contact-messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-subdomain": sub, origin: `http://${sub}.${root}`, host: `${sub}.${root}`, "x-forwarded-for": "198.51.100.8" },
      body: JSON.stringify({ name: "Coop Buyer", email: "coop@f1016.invalid", subject: built.subject, body: built.body }),
    }) as never);
    assert.equal(res.status, 201, await res.clone().text());
    const rows = await withTenantContext(T, (tx) => tx.customerMessage.findMany({ where: { tenantId: T } }));
    assert.equal(rows.length, 1);
    assert.ok(isQuoteSubject(rows[0].subject) && rows[0].body.includes("Quantity wanted: 2500"));
  } finally { await purgeTenant(T); }
});
