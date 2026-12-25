import assert from "node:assert/strict";
import { backspaceRemove, clampStep, filterOptions, formatBytes, formatMinor, matchesAccept, moneyFormat, nextActive, parseMinor, sanitizeMoneyTyping, stepBy, toggleValue, validateFile, type Option } from "../../components/dashboard/ui/form-logic";

const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };

for (const locale of ["en-US", "de-DE", "fr-FR", "en-IN", "de-CH"]) {
  t(`currency round trip ${locale}`, () => {
    const f = moneyFormat(locale, 2);
    for (const m of [0, 1, 5, 99, 100, 101, 1999, 10_000_00, 123_456_789, 999_999_999_999, 19_99, -1, -250_075, 1_00_00_000]) {
      const s = formatMinor(m, f);
      assert.equal(parseMinor(s, f), m, `${locale} ${m} -> "${s}"`);
    }
  });
}
t("0.1 + 0.2 style drift cannot happen: 19.99 is exactly 1999", () => {
  const f = moneyFormat("en-US", 2);
  assert.equal(parseMinor("19.99", f), 1999);
  assert.equal(parseMinor("1.15", f), 115);
  assert.equal(parseMinor("1.005", f), null); // third decimal rejected, not rounded
  assert.equal(parseMinor("0.29", f), 29);
  assert.equal(parseMinor("4.35", f), 435); // 4.35*100 = 434.99999999999994 as a float
  assert.equal(parseMinor("8.2", f), 820);
});
t("currency parse edge cases", () => {
  const f = moneyFormat("en-US", 2);
  assert.equal(parseMinor("", f), null);
  assert.equal(parseMinor("abc", f), null);
  assert.equal(parseMinor("1.2.3", f), null);
  assert.equal(parseMinor("1,234.5", f), 123450);
  assert.equal(parseMinor(".5", f), 50);
  assert.equal(parseMinor("5.", f), 500);
  assert.equal(parseMinor("-0", f), 0);
  assert.equal(parseMinor("9".repeat(16), f), null);
  assert.equal(formatMinor(5, f), "0.05");
  assert.equal(formatMinor(1.5, f), "");
});
t("zero-decimal currency and German separators", () => {
  const jp = moneyFormat("ja-JP", 0);
  assert.equal(parseMinor("1,500", jp), 1500);
  assert.equal(parseMinor("1.5", jp), null);
  assert.equal(formatMinor(1500, jp), "1,500");
  const de = moneyFormat("de-DE", 2);
  assert.equal(formatMinor(123456789, de), "1.234.567,89");
  assert.equal(parseMinor("1.234.567,89", de), 123456789);
  assert.equal(sanitizeMoneyTyping("12a,5x", de, false), "12,5");
  assert.equal(sanitizeMoneyTyping("-5", moneyFormat("en-US"), false), "5");
  assert.equal(sanitizeMoneyTyping("-5.5.5", moneyFormat("en-US"), true), "-5.55");
});

const opts: Option[] = [
  { value: "a", label: "Apple" }, { value: "b", label: "Banana", disabled: true }, { value: "c", label: "Cherry" }, { value: "p", label: "Pineapple" },
];
t("filterOptions ranks prefix before substring", () => {
  assert.deepEqual(filterOptions(opts, "ap").map((o) => o.value), ["a", "p"]);
  assert.deepEqual(filterOptions(opts, "  ").length, 4);
  assert.deepEqual(filterOptions(opts, "zzz"), []);
});
t("nextActive skips disabled, wraps, Home/End", () => {
  assert.equal(nextActive(opts, -1, "ArrowDown"), 0);
  assert.equal(nextActive(opts, 0, "ArrowDown"), 2); // skips disabled Banana
  assert.equal(nextActive(opts, 3, "ArrowDown"), 0); // wraps
  assert.equal(nextActive(opts, 0, "ArrowUp"), 3);
  assert.equal(nextActive(opts, -1, "ArrowUp"), 3);
  assert.equal(nextActive(opts, 2, "Home"), 0);
  assert.equal(nextActive(opts, 0, "End"), 3);
  assert.equal(nextActive([], 0, "ArrowDown"), -1);
  assert.equal(nextActive([{ value: "x", label: "x", disabled: true }], -1, "ArrowDown"), -1);
});
t("multi-select backspace and toggle", () => {
  assert.deepEqual(backspaceRemove(["a", "b"], ""), ["a"]);
  assert.deepEqual(backspaceRemove(["a", "b"], "x"), ["a", "b"]);
  assert.deepEqual(backspaceRemove([], ""), []);
  assert.deepEqual(toggleValue(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleValue(["a", "b"], "a"), ["b"]);
});
t("stepper clamps, snaps and avoids float drift", () => {
  assert.equal(clampStep(15, { min: 0, max: 10 }), 10);
  assert.equal(clampStep(-3, { min: 0 }), 0);
  assert.equal(clampStep(7, { min: 0, max: 10, step: 5 }), 5);
  assert.equal(clampStep(12, { min: 0, max: 11, step: 5 }), 10);
  assert.equal(clampStep(Number.NaN, { min: 2 }), 2);
  assert.equal(stepBy(0.1, 1, { step: 0.1 }), 0.2);
  assert.equal(stepBy(0.2, 1, { step: 0.1 }), 0.3);
  assert.equal(stepBy(1, -1, { min: 1 }), 1);
  assert.equal(stepBy(5, 1, { big: true, max: 100 }), 15);
});
t("file validation", () => {
  const png = { name: "a.PNG", size: 2048, type: "image/png" };
  assert.equal(validateFile(png, { accept: "image/*", maxBytes: 5000 }), null);
  assert.match(validateFile(png, { accept: ".pdf" })!, /not an accepted/);
  assert.match(validateFile({ ...png, size: 6_000_000 }, { maxBytes: 5_000_000 })!, /5\.7 MB.*4\.8 MB/);
  assert.match(validateFile({ ...png, size: 0 }, {})!, /empty/);
  assert.ok(matchesAccept({ name: "x.pdf", size: 1, type: "" }, ".pdf, image/png"));
  assert.equal(formatBytes(1536), "1.5 KB");
});
