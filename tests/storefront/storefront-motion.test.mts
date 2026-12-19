// Storefront motion budget scan. Run: npx tsx tests/storefront/storefront-motion.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
const start = css.indexOf("Storefront interaction layer");
const sf = css.slice(start, css.indexOf("Dashboard overlay system"));

describe("storefront interaction layer (sf-*)", () => {
  it("exists and is scoped", () => {
    assert.ok(start > 0);
    assert.match(sf, /\[data-storefront\]/);
  });
  it("animation durations stay within 400ms except the looping placeholder shimmer", () => {
    for (const m of sf.matchAll(/animation:\s*([\w-]+)\s+(\d+(?:\.\d+)?)(ms|s)/g)) {
      const ms = m[3] === "s" ? Number(m[2]) * 1000 : Number(m[2]);
      if (m[1] === "sf-shimmer") continue;
      assert.ok(ms <= 400, `${m[1]} ${ms}ms`);
    }
  });
  it("keyframes animate only transform and opacity", () => {
    for (const m of sf.matchAll(/@keyframes\s+(sf-[\w-]+)\s*\{([\s\S]*?)\}\s*(?=\.|@|:|\/\*|$)/g)) {
      const props = [...m[2].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
      for (const p of props) assert.ok(p === "transform" || p === "opacity", `${m[1]} uses ${p}`);
    }
  });
  it("every sf animation class has a reduced-motion override", () => {
    const rm = sf.slice(sf.indexOf("prefers-reduced-motion"));
    for (const c of [".sf-bump", ".sf-fade-up", ".sf-fade-in", ".sf-stagger", ".sf-img-ph::before"]) assert.ok(rm.includes(c), c);
  });
  it("no hard-coded colours", () => {
    assert.doesNotMatch(sf, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
