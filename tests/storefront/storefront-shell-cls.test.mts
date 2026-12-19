// SF-C-01 regression (static): the storefront shell must not change geometry with scroll, and the hero must not claim anything it cannot prove.
// Live shift probe: npm run check:storefront-cls. Run: npx tsx tests/storefront/storefront-shell-cls.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const nav = read("components/storefront/layout/StorefrontNavbar.tsx");
const css = read("app/globals.css");
const hero = read("components/storefront/sections/Hero.tsx");
const defaults = read("lib/storefront/home-content-defaults.ts");

describe("SF-C-01 navbar geometry is scroll-invariant", () => {
  const header = nav.slice(nav.indexOf("<header"), nav.indexOf("{/* Logo */}"));
  it("header has a constant height and never transitions layout properties", () => {
    assert.match(header, /h-20/);
    assert.doesNotMatch(header, /margin-top|mt-3|mt-9|h-14|\[transition:/);
    assert.doesNotMatch(nav, /\[transition:(margin|height|padding|max-width)/);
  });
  it("capsule state does not resize logo, links or container", () => {
    assert.doesNotMatch(nav, /capsule \? "h-9 w-9"/);
    assert.doesNotMatch(nav, /capsule && "gap-3/);
    assert.doesNotMatch(nav, /!capsule && "2xl:inline"/);
    assert.match(nav, /useNavScrollProgress\(headerRef\)/, "scroll-linked morph, not a threshold flip");
    assert.match(nav, /sf-nav-wrap/, "content width follows the morph variable");
  });
  it("capsule layers animate opacity/transform only", () => {
    const block = css.slice(css.indexOf(".sf-nav-bar"), css.indexOf("Storefront native smooth scroll"));
    for (const m of block.matchAll(/transition:\s*([^;]+);/g)) assert.doesNotMatch(m[1], /\b(height|width|margin|padding|top|left|max-width)\b/);
    assert.match(block, /--nav-p/, "morph is driven by the scroll-progress variable");
  });
});

describe("storefront smooth scroll CSS", () => {
  it("has scroll-padding, scrollbar-gutter and a reduced-motion off switch", () => {
    assert.match(css, /html:has\(\[data-storefront\]\)\s*\{[^}]*scroll-behavior:\s*smooth[^}]*scroll-padding-top[^}]*scrollbar-gutter:\s*stable/);
    assert.match(css, /prefers-reduced-motion: reduce\) \{ html:has\(\[data-storefront\]\) \{ scroll-behavior: auto/);
  });
});

describe("hero honesty (SF-C-02)", () => {
  it("contains no fake urgency, ratings or unverifiable claims", () => {
    for (const re of [/selling fast/i, /only \d+ left/i, /countdown/i, /100% certified/i, /lab-tested/i, /bratings?b/i, /limited time/i]) assert.doesNotMatch(hero.replace(/LEGACY_EYEBROW = .*/, ""), re);
    assert.doesNotMatch(defaults, /100% Certified|Lab-tested/);
  });
  it("is CSS-first (no framer hidden initial state) so the h1 is the LCP without JS", () => {
    assert.doesNotMatch(hero, /framer-motion|initial="hidden"|"use client"/);
    assert.match(hero, /fetchPriority="high"/);
    assert.ok(hero.includes("preload("));
  });
});
