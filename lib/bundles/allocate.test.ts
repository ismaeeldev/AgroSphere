import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allocateBundleUnitPrices } from "./shared";

const sumMinor = (price: number, items: { productId: string; price: number; quantity: number }[]) => {
  const m = allocateBundleUnitPrices(price, items);
  return items.reduce((s, i) => s + Math.round((m.get(i.productId) ?? 0) * 100) * i.quantity, 0);
};

describe("allocateBundleUnitPrices", () => {
  it("rows sum exactly to the bundle price (no rounding drift in finance top-products)", () => {
    const three = [1, 2, 3].map((n) => ({ productId: "p" + n, price: 1, quantity: 1 }));
    assert.equal(sumMinor(10, three), 1000);
    const mixed = [{ productId: "a", price: 7.5, quantity: 1 }, { productId: "b", price: 3.2, quantity: 2 }, { productId: "c", price: 1.1, quantity: 3 }];
    assert.equal(sumMinor(9.99, mixed), 999);
  });
});

describe("allocateBundleUnitPrices edge cases", () => {
  it("a near-worthless qty-1 row cannot absorb a negative residual: cents are shifted between two rows instead", () => {
    const items = [{ productId: "a", price: 0.06, quantity: 1 }, { productId: "b", price: 88.77, quantity: 5 }, { productId: "c", price: 668.76, quantity: 5 }];
    assert.equal(sumMinor(633.64, items), 63364);
  });
});

describe("bundleSavings", () => {
  it("rounds the saving percentage DOWN (never overstates)", async () => {
    const { bundleSavings } = await import("./shared");
    assert.equal(bundleSavings([{ price: 3, quantity: 1 }], 2).savingsPercent, 33);
    assert.equal(bundleSavings([{ price: 100, quantity: 100 }], 1.01).savingsPercent, 99);
  });
});

describe("parseBundleInput", () => {
  it("leaves description/image undefined when absent (an edit keeps them) and null when explicitly cleared", async () => {
    const { parseBundleInput } = await import("./shared");
    const base = { name: "n", price: 5, items: [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 1 }] };
    const absent = parseBundleInput(base);
    const cleared = parseBundleInput({ ...base, description: "", image: null });
    assert.ok(absent.ok && cleared.ok);
    if (absent.ok && cleared.ok) {
      assert.equal(absent.data.description, undefined);
      assert.equal(cleared.data.description, null);
      assert.equal(cleared.data.image, null);
    }
  });
});

describe("parseBundleInput price strings", () => {
  it("accepts plain decimals only (no hex/exponent forms that Number() would coerce)", async () => {
    const { parseBundleInput } = await import("./shared");
    const mk = (price: unknown) => parseBundleInput({ name: "n", price, items: [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 1 }] });
    for (const bad of ["0x10", "1e1", "Infinity", "1,5", "-5"]) assert.equal(mk(bad).ok, false, bad);
    for (const good of ["19.99", " 5 ", ".5", "7."]) assert.equal(mk(good).ok, true, good);
  });
});
