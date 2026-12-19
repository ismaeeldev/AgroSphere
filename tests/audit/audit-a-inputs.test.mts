// audit-a: pure input validators of the money area (no DB, no network): hostile / unicode / NaN-like / oversized input must produce a clean validation
// result, never a throw and never a value the database cannot store. Run: npx tsx --env-file=.env.local tests/audit/audit-a-inputs.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { parseShippingAddress } = await import("../../lib/checkout/shared");
const { parseDiscountInput } = await import("../../lib/discounts/shared");
const { parseBundleInput } = await import("../../lib/bundles/shared");
const { validatePriceBreaks } = await import("../../lib/pricing/volume-pricing");
const { parsePolicyInput, parseReturnInput } = await import("../../lib/store-policies/shared");
const { manualOrderSchema } = await import("../../lib/orders/manual-order");
const { orderNoteBodySchema } = await import("../../lib/orders/notes");
const { estimateStripeFeeMinor, planFeeReconciliation } = await import("../../lib/payments/stripe-fee");
const { toMinorUnits, fromMinorUnits } = await import("../../lib/checkout/take-rate");

const addr = { fullName: "Audit A", phone: "+1 000 000", line1: "1 Test Rd", line2: "", city: "Testville", region: "", postalCode: "", country: "US" };

describe("A-010 shipping address: characters PostgreSQL cannot store are a field error, not a 500", () => {
  it("NUL and other control characters are rejected for every text field; ordinary unicode (accents, CJK, emoji, RTL) is kept", () => {
    for (const field of ["fullName", "line1", "line2", "city", "region", "postalCode", "country"] as const) {
      for (const bad of ["a\u0000b", "x\u0001y", "line\nbreak", "tab\there", "del\u007f"]) {
        const r = parseShippingAddress({ ...addr, [field]: bad });
        assert.equal(r.ok, false, `${field} ${JSON.stringify(bad)} must be rejected`);
        assert.ok(!r.ok && r.fieldErrors[field], `${field} carries the field error`);
      }
    }
    const ok = parseShippingAddress({ ...addr, fullName: "José Åström 王小明 🌾 مرحبا", city: "Zürich" });
    assert.ok(ok.ok);
  });
});

describe("shipping address limits", () => {
  it("over-long fields and missing/wrong-typed bodies are field errors; duplicates in arrays do not matter", () => {
    assert.ok(!parseShippingAddress({ ...addr, line1: "x".repeat(201) }).ok);
    assert.ok(!parseShippingAddress({ ...addr, phone: "abc" }).ok);
    for (const bad of [null, undefined, 5, "s", [], [1]]) assert.ok(!parseShippingAddress(bad).ok);
  });
});

describe("discount input", () => {
  const base = { code: "SAVE10", type: "percentage", value: 10 };
  it("rejects percentage > 100, value <= 0, > 2 decimals, NaN-like strings, negative limits and bad dates; accepts the boundaries", () => {
    const bad = (o: Record<string, unknown>) => !parseDiscountInput({ ...base, ...o }).ok;
    assert.ok(bad({ value: 100.01 }) && bad({ value: 0 }) && bad({ value: -1 }) && bad({ value: 10.005 }) && bad({ value: "NaN" }) && bad({ value: "1e3" }) && bad({ value: Infinity }));
    assert.ok(bad({ type: "fixed", value: 1e8 }));
    assert.ok(bad({ usageLimitGlobal: 0 }) && bad({ usageLimitGlobal: 1.5 }) && bad({ usageLimitGlobal: 1_000_001 }) && bad({ usageLimitPerCustomer: -1 }));
    assert.ok(bad({ minimumOrderValue: -0.01 }));
    assert.ok(bad({ startDate: "2026-02-30T00:00:00Z", expiryDate: "garbage" }) && bad({ startDate: "2026-05-01", expiryDate: "2026-04-01" }));
    assert.ok(bad({ code: "has space" }) && bad({ code: "x".repeat(41) }) && bad({ code: "" }) && bad({ code: "a\u0000b" }));
    assert.ok(bad({ scope: "products", scopeIds: [] }) && bad({ scope: "products", scopeIds: [1] }) && bad({ scope: "galaxy" }));
    assert.ok(!bad({ value: 100 }) && !bad({ value: 0.01 }) && !bad({ type: "fixed", value: 99999999.99 }) && !bad({ usageLimitGlobal: 1_000_000 }) && !!bad({ code: "ÄÖÜ-ß_1" }) /* F-2118: codes are ASCII letters, digits, - and _ only */ && !bad({ code: "SPRING-2026_a" }));
  });
  it("extra / mass-assignment fields never reach the parsed data", () => {
    const r = parseDiscountInput({ ...base, redemptionsUsed: 5, tenantId: "other", id: "x", isActive: true });
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(Object.keys(r.data).sort(), ["code", "expiryDate", "isActive", "minimumOrderValue", "scope", "scopeIds", "startDate", "type", "usageLimitGlobal", "usageLimitPerCustomer", "value"]);
  });
});

describe("bundle, price break, policy, return, manual order, note input", () => {
  it("bundle price: > 2 decimals, 0, negative, text with hex/exponent, absurdly large; duplicate / too few / too many constituents", () => {
    const items = [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 1 }];
    for (const price of [0, -1, 0.001, "0x10", "1e1", NaN, Infinity, 1e12, "", null, [5], {}]) assert.ok(!parseBundleInput({ name: "b", price, items }).ok, String(price));
    assert.ok(!parseBundleInput({ name: "b", price: 5, items: [items[0], items[0]] }).ok);
    assert.ok(!parseBundleInput({ name: "b", price: 5, items: [items[0]] }).ok);
    assert.ok(!parseBundleInput({ name: "x".repeat(121), price: 5, items }).ok);
    assert.ok(parseBundleInput({ name: "ok", price: "5.50", items }).ok);
  });
  it("price breaks: ascending, strictly below base, strictly decreasing, 2 decimals, bounded", () => {
    assert.ok(validatePriceBreaks([{ minQty: 5, price: 9 }, { minQty: 10, price: 8 }], 10).ok);
    for (const bad of [[{ minQty: 5, price: 10 }], [{ minQty: 5, price: 9 }, { minQty: 5, price: 8 }], [{ minQty: 10, price: 9 }, { minQty: 5, price: 8 }], [{ minQty: 5, price: 8 }, { minQty: 10, price: 9 }], [{ minQty: 1, price: 9 }], [{ minQty: 5, price: 8.999 }], [{ minQty: 5.5, price: 8 }], [{ minQty: "5", price: "8" }], "x", 5, { a: 1 }, Array.from({ length: 11 }, (_, i) => ({ minQty: i + 2, price: 9 - i * 0.01 }))]) {
      assert.ok(!validatePriceBreaks(bad as never, 10).ok, JSON.stringify(bad).slice(0, 60));
    }
  });
  it("store policies: minimum order and return window are bounded numbers; unknown keys are refused", () => {
    for (const body of [{ minimumOrderAmount: -1 }, { minimumOrderAmount: 1e7 }, { minimumOrderAmount: "NaN" }, { minimumOrderAmount: 1.234, returnWindowDays: 400 }, { returnWindowDays: -1 }, { returnWindowDays: 1.5 }, { taxId: "<x>" }, { deliveryLeadTime: "a\nb" }, { isAdmin: true }, [], null]) {
      assert.ok(!parsePolicyInput(body as never).ok, JSON.stringify(body));
    }
    assert.ok(parsePolicyInput({ minimumOrderAmount: "10.50", returnWindowDays: "14" }).ok);
  });
  it("return input: unknown reason and 'other' without a note are refused; long notes too", () => {
    assert.ok(!parseReturnInput({ reason: "nope" }).ok);
    assert.ok(!parseReturnInput({ reason: "other", note: "x" }).ok);
    assert.ok(!parseReturnInput({ reason: "damaged", note: "x".repeat(5000) }).ok);
    assert.ok(parseReturnInput({ reason: "damaged", note: " fine " }).ok);
  });
  it("manual order: quantities are whole numbers 1..100000, at least one line, off-platform needs a note; prices/totals can never be supplied", () => {
    const base = { customer: { mode: "existing", customerId: "c" }, items: [{ productId: "p", quantity: 1 }], shippingAddress: { line1: "a", city: "b", country: "c" }, paymentMethod: "off_platform", paymentNote: "cash" };
    assert.ok(manualOrderSchema.safeParse(base).success);
    for (const q of [0, -1, 1.5, "2", NaN, Infinity, 100001, null]) assert.ok(!manualOrderSchema.safeParse({ ...base, items: [{ productId: "p", quantity: q }] }).success, String(q));
    assert.ok(!manualOrderSchema.safeParse({ ...base, items: [] }).success);
    assert.ok(!manualOrderSchema.safeParse({ ...base, paymentNote: "" }).success);
    const withPrice = manualOrderSchema.safeParse({ ...base, total: 0, items: [{ productId: "p", quantity: 1, price: 0 }] });
    assert.ok(withPrice.success);
    if (withPrice.success) assert.ok(!("total" in withPrice.data) && !("price" in withPrice.data.items[0]), "client price / total are stripped");
  });
  it("order notes: trimmed, 1..2000 characters", () => {
    assert.ok(!orderNoteBodySchema.safeParse("   ").success);
    assert.ok(!orderNoteBodySchema.safeParse("x".repeat(2001)).success);
    assert.ok(orderNoteBodySchema.safeParse("x".repeat(2000)).success);
    for (const v of [null, undefined, 5, [], {}]) assert.ok(!orderNoteBodySchema.safeParse(v).success);
  });
});

describe("money maths", () => {
  it("fee estimate: integer, never negative, never above the charge; NaN/negative/zero totals are fee 0", () => {
    for (const t of [NaN, -5, 0, Infinity]) assert.equal(estimateStripeFeeMinor(t, "USD"), 0);
    for (const t of [1, 30, 31, 50, 99, 1234, 10000, 999999, 2 ** 31]) {
      const f = estimateStripeFeeMinor(t, "USD");
      assert.ok(Number.isInteger(f) && f >= 0 && f <= t, `${t} -> ${f}`);
    }
    assert.equal(estimateStripeFeeMinor(10000, "USD"), 320);
    assert.equal(estimateStripeFeeMinor(50, "USD"), 31);
  });
  it("reconciliation always lands on actual: collected + adjustment == actual for every pair, platform net 0", () => {
    for (let c = 0; c <= 400; c += 37) for (let a = 0; a <= 400; a += 41) {
      const p = planFeeReconciliation(c, a);
      const after = p.kind === "refund_excess" ? c - p.amountMinor : p.kind === "reverse_shortfall" ? c + p.amountMinor : c;
      assert.equal(after, a, `${c} vs ${a}`);
    }
  });
  it("minor-unit conversion round-trips for every cent value and respects zero-decimal currencies; three-decimal currencies are refused loudly", () => {
    for (let c = 0; c < 20000; c += 7) assert.equal(toMinorUnits(fromMinorUnits(c, "USD"), "USD"), c);
    assert.equal(toMinorUnits(1234, "JPY"), 1234);
    assert.equal(fromMinorUnits(1234, "JPY"), 1234);
    assert.throws(() => toMinorUnits(1, "KWD"));
  });
});

describe("discount status clock boundaries (fake clock)", () => {
  it("expiry is inclusive (expired AT the instant), start is exclusive-until-reached, exhausted only when used >= limit, kill switch wins", async () => {
    const { computeDiscountStatus } = await import("../../lib/discounts/shared");
    const now = new Date("2026-06-01T12:00:00.000Z");
    const d = (o: Record<string, unknown>) => computeDiscountStatus({ isActive: true, startDate: null, expiryDate: null, usageLimitGlobal: null, redemptionsUsed: 0, ...o } as never, now);
    assert.equal(d({ expiryDate: new Date(now.getTime() + 1) }), "active");
    assert.equal(d({ expiryDate: new Date(now.getTime()) }), "expired");
    assert.equal(d({ startDate: new Date(now.getTime() + 1) }), "scheduled");
    assert.equal(d({ startDate: new Date(now.getTime()) }), "active");
    assert.equal(d({ usageLimitGlobal: 5, redemptionsUsed: 4 }), "active");
    assert.equal(d({ usageLimitGlobal: 5, redemptionsUsed: 5 }), "exhausted");
    assert.equal(d({ isActive: false, expiryDate: new Date(0), usageLimitGlobal: 1, redemptionsUsed: 9 }), "deactivated");
    assert.equal(d({ expiryDate: new Date(0), usageLimitGlobal: 1, redemptionsUsed: 9 }), "expired");
  });
});
