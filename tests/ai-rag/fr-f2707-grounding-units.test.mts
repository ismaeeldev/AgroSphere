// F-2707: the grounding check understands other digit scripts and units: a wrong-unit number is not grounded; Urdu/Hindi digits and unit words work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGrounding, extractClaims, unitClass, ungroundedAgainstTexts } from "../../lib/rag/grounding";
import { foldDigits, numbersIn } from "../../lib/rag/terms";
const chunk = (content: string) => [{ id: "c1", content }];
test("digit folding", () => {
  assert.equal(foldDigits("۲.۵ گرام ٣ ४"), "2.5 گرام 3 4");
  assert.deepEqual(numbersIn("خوراک ۲.۵ ملی لیٹر"), ["2.5"]);
});
test("unit classes", () => {
  assert.deepEqual(["ml", "g", "acres", "days", "%", "گرام", "लीटर", "times"].map(unitClass), ["ml", "g", "acre", "day", "percent", "g", "l", "count"]);
});
test("Urdu/Hindi claims are extracted", () => {
  assert.deepEqual(extractClaims("۲.۵ گرام فی لیٹر"), [{ n: "2.5", cls: "g" }]);
  assert.deepEqual(extractClaims("प्रति एकड़ 500 ग्राम"), [{ n: "500", cls: "g" }]);
});
test("a wrong-unit number is ungrounded, the right unit passes", () => {
  const c = chunk("Mancozeb: use 2.5 g per litre of water every 14 days.");
  assert.equal(checkGrounding("Use 2.5 g per litre [1].", c).ok, true);
  const bad = checkGrounding("Use 2.5 ml per litre [1].", c);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.ungroundedNumbers, ["2.5"]);
  assert.equal(checkGrounding("Repeat every 14 days [1].", c).ok, true);
  assert.equal(checkGrounding("Repeat every 14 hours [1].", c).ok, false);
});
test("g vs kg and ml vs l are different units", () => {
  const c = chunk("Use 2.5 g in 1 l of water.");
  assert.equal(checkGrounding("Use 2.5 kg [1].", c).ok, false);
  assert.equal(checkGrounding("Use 2.5 ml [1].", c).ok, false);
  assert.equal(checkGrounding("Use 2.5 g in 1 litre [1].", c).ok, true);
});
test("answers in Urdu digits are checked against the Roman-digit source", () => {
  const c = chunk("Use 2.5 g per litre.");
  assert.equal(checkGrounding("۲.۵ گرام فی لیٹر [1]", c).ok, true);
  assert.equal(checkGrounding("۹ گرام فی لیٹر [1]", c).ok, false);
});
test("bare figures in a source still ground (no unit to compare)", () => {
  assert.equal(checkGrounding("Dose is 2.5 g [1].", chunk("Rate | 2.5")).ok, true);
  assert.deepEqual(ungroundedAgainstTexts("Use 2.5 ml.", ['{"dose":"2.5 g"}']), ["2.5"]);
});
