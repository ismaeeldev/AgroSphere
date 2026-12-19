// F-2777: an area typed with Urdu or Devanagari digits (Urdu keyboard) is read as the same number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDecimal, toNumberApprox } from "../../lib/dosage/exact";

test("Urdu-digit decimal is read as ASCII", () => {
  const r = parseDecimal("\u06F2.\u06F5");
  assert.ok(r);
  assert.equal(toNumberApprox(r!), 2.5);
});

test("Arabic-Indic digits and Devanagari digits with a decimal comma are read", () => {
  assert.equal(toNumberApprox(parseDecimal("\u0662\u066B\u0665")!), 2.5);
  assert.equal(toNumberApprox(parseDecimal("\u0968,\u096B")!), 2.5);
});

test("ASCII input and garbage are unchanged", () => {
  assert.equal(toNumberApprox(parseDecimal("2.5")!), 2.5);
  assert.equal(parseDecimal("2.5.5"), null);
  assert.equal(parseDecimal("1,500"), null);
});
