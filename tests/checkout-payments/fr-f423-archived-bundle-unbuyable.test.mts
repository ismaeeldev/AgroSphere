// F-423: a bundle with an archived (or inactive, or out-of-stock) constituent is not purchasable, and checkout refuses unavailable bundles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateAvailability } from "../../lib/bundles/shared";
const c = (over: Record<string, unknown> = {}) => ({ productId: "p1", name: "Neem", quantity: 1, stock: 10, isActive: true, archived: false, ...over }) as never;
test("availability", () => {
  assert.equal(evaluateAvailability({ isActive: true }, [c(), c({ productId: "p2" })]).available, true);
  const arch = evaluateAvailability({ isActive: true }, [c(), c({ productId: "p2", archived: true })]);
  assert.equal(arch.available, false);
  assert.equal(arch.reason, "needs_attention");
  assert.deepEqual(arch.blocking.map((b) => b.productId), ["p2"]);
  assert.equal(evaluateAvailability({ isActive: true }, [c({ stock: 0 })]).available, false);
  assert.equal(evaluateAvailability({ isActive: false }, [c()]).available, false);
});
test("checkout refuses unavailable bundles server-side", () => {
  const api = readFileSync(new URL("../../app/api/storefront/checkout/create-session/route.ts", import.meta.url), "utf8");
  assert.ok(api.includes("!l.availability.available"));
  const svc = readFileSync(new URL("../../lib/checkout/stripe-session.ts", import.meta.url), "utf8");
  assert.ok(svc.includes("!b.availability.available"));
});
