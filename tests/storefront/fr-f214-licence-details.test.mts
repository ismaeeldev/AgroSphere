import test from "node:test";
import assert from "node:assert/strict";
import { parseLicenceDetails } from "../../lib/checkout/licence-format";

const now = new Date("2026-11-26T10:00:00Z");
test("F-214 empty optional fields are fine", () => {
  assert.deepEqual(parseLicenceDetails(undefined, "", now), { ok: true, issuer: null, expiry: null });
});
test("F-214 future and same-day expiry accepted, past refused", () => {
  const f = parseLicenceDetails(" State Board ", "2027-01-31", now);
  assert.ok(f.ok && f.issuer === "State Board" && f.expiry?.toISOString().startsWith("2027-01-31"));
  assert.ok(parseLicenceDetails("", "2026-11-26", now).ok);
  const p = parseLicenceDetails("", "2026-11-25", now);
  assert.ok(!p.ok && /expired/.test(p.message));
});
test("F-214 bad date and long issuer refused", () => {
  assert.ok(!parseLicenceDetails("", "2026-02-31", now).ok);
  assert.ok(!parseLicenceDetails("", "soon", now).ok);
  assert.ok(!parseLicenceDetails("x".repeat(81), "", now).ok);
});
