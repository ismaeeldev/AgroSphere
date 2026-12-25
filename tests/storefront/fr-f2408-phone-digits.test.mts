// F-2408: a phone number needs at least 7 digits (a dash or dots no longer pass).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseShippingAddress } from "../../lib/checkout/shared";

const addr = { fullName: "A B", phone: "", line1: "1 Rd", line2: "", city: "T", region: "", postalCode: "", country: "US" };
test("phone digit count", () => {
  assert.equal(parseShippingAddress({ ...addr, phone: "..." }).ok, false);
  assert.equal(parseShippingAddress({ ...addr, phone: "-" }).ok, false);
  assert.equal(parseShippingAddress({ ...addr, phone: "+254 712 345 678" }).ok, true);
});
