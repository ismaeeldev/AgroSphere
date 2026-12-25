// F-1045: optional GPS pin validation, formatting and map link; the address schema accepts it and rejects junk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidGpsPin, formatGpsPin, gpsPinUrl } from "../../lib/checkout/gps-pin";
import { parseShippingAddress } from "../../lib/checkout/shared";
import { shippingAddressLines } from "../../lib/orders/invoice-pdf";
const base = { fullName: "Jo", phone: "+254 700 000000", line1: "Farm", city: "Nakuru", country: "Kenya" };
test("pin format", () => {
  assert.equal(formatGpsPin(-1.2864, 36.8172), "-1.28640,36.81720");
  assert.ok(isValidGpsPin("-1.28640,36.81720"));
  assert.ok(isValidGpsPin("0,0"));
  assert.ok(!isValidGpsPin("91,10"));
  assert.ok(!isValidGpsPin("10,181"));
  assert.ok(!isValidGpsPin("abc"));
  assert.match(gpsPinUrl("-1.2864,36.8172") ?? "", /^https:\/\/www\.openstreetmap\.org\/\?mlat=-1\.2864&mlon=36\.8172/);
  assert.equal(gpsPinUrl("nope"), null);
});
test("address schema", () => {
  assert.equal(parseShippingAddress({ ...base }).ok, true);
  assert.equal(parseShippingAddress({ ...base, gpsPin: "" }).ok, true);
  const ok = parseShippingAddress({ ...base, gpsPin: "-1.28640,36.81720" });
  assert.equal(ok.ok, true);
  const bad = parseShippingAddress({ ...base, gpsPin: "99,999" });
  assert.equal(bad.ok, false);
  assert.ok(shippingAddressLines({ ...base, gpsPin: "-1.2,36.8" }).includes("GPS: -1.2,36.8"));
});
