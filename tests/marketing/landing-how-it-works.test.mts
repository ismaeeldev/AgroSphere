// "How it works" must (1) animate only once JS enhanced it and never under reduced motion, (2) avoid inline style attributes (page CSP), (3) show every step with no JS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const comp = read("components/marketing/HowSteps.tsx");
const css = read("components/marketing/landing/landing.css");

test("scroll progress is driven through the CSSOM, never an inline style attribute", () => {
  assert.ok(comp.includes('setProperty("--hw-p"'));
  assert.equal(/style=\{\{/.test(comp), false, "no inline style objects (blocked by the CSP)");
});
test("reduced motion leaves every step visible and static", () => {
  assert.ok(comp.includes("prefers-reduced-motion: reduce"));
  const guard = comp.indexOf("prefers-reduced-motion: reduce"), enhance = comp.indexOf('dataset.enhanced = "true"');
  assert.ok(guard > -1 && enhance > guard, "the reduced-motion check returns before the section is marked enhanced");
});
test("dimmed/animated states only exist once enhanced (server HTML shows all steps)", () => {
  assert.ok(/\.hw\[data-enhanced\] \.hw-card\[data-active="false"\]/.test(css));
  assert.equal(/\.hw-card\[data-active="false"\]/.test(css.replace(/\.hw\[data-enhanced\][^{]*\{[^}]*\}/g, "")), false, "no un-gated dimming rule");
  assert.ok(comp.includes('data-active="true"'), "server markup defaults to active (visible)");
});
test("three steps, each with a threshold, and a vertical rail for phones", () => {
  assert.ok(/THRESHOLDS = \[[^\]]+\]/.test(comp));
  assert.ok(comp.includes("hw-fill-y") && comp.includes("hw-fill-x"));
});
