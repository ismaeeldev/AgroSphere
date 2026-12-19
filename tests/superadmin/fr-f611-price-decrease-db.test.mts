// F-611: the price-change notice says the price drops for locked tenants on a decrease, and keeps the lock wording on an increase.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
const { priceChangeNoticeHtml } = await import("../../lib/notifications/platform-billing");
const base = { tenantName: "Farm", tierName: "Standard", lockEndsOn: "2027-01-01" };
describe("F-611 price change notice", () => {
  it("decrease: lower price applies from the next invoice", () => {
    const h = priceChangeNoticeHtml({ ...base, oldMinor: 4900, newMinor: 3900 });
    assert.match(h, /dropping/);
    assert.match(h, /from your next invoice/);
    assert.doesNotMatch(h, /stays at/);
  });
  it("increase: locked price stays until the lock ends", () => {
    const h = priceChangeNoticeHtml({ ...base, oldMinor: 3900, newMinor: 4900 });
    assert.match(h, /stays at/);
    assert.match(h, /2027-01-01/);
  });
});
