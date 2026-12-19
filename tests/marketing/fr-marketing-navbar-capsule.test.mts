// The marketing navbar morphs exactly like the storefront one: scroll-linked (--nav-p), transparent at the top, capsule when scrolled, the capsule
// stays while a dropdown is open, only the mobile sheet locks the full bar; dropdown panels centre under the bar with a small gap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const m = read("../../components/marketing/layout/MarketingNavbar.tsx");
const d = read("../../components/marketing/layout/NavDropdown.tsx");
const sf = read("../../components/storefront/layout/StorefrontNavbar.tsx");
const css = read("../../app/globals.css");
test("marketing navbar uses the shared scroll-linked capsule", () => {
  assert.ok(m.includes("useNavScrollProgress(headerRef)") && m.includes("sf-nav-pill") && m.includes("sf-nav-bar") && m.includes("sf-nav-wrap"));
  assert.ok(m.includes('data-nav-lock={sheetOpen ? "true" : undefined}'), "only the mobile sheet locks the full bar");
  assert.ok(!/openId \|\| sheetOpen/.test(m), "an open dropdown must not remove the capsule");
  assert.ok(/className="sf-nav fixed inset-x-0 top-0 z-50 h-20/.test(m), "constant-height fixed header");
});
test("css maps --nav-p to opacity, scale and width; lock forces the bar; pointer cursor in the bars", () => {
  assert.match(css, /\.sf-nav-pill \{[^}]*opacity: var\(--nav-p\)/);
  assert.match(css, /\.sf-nav-wrap \{ max-width: calc\(/);
  assert.match(css, /data-nav-lock="true"\] \.sf-nav-pill \{ opacity: 0/);
  assert.match(css, /\.sf-nav :is\(a\[href\], button:not\(:disabled\)[^)]*\) \{ cursor: pointer; \}/);
});
test("dropdown and mega panels sit 2px under the bar box and keep the hover area continuous", () => {
  assert.ok(d.includes("top-[calc(100%-2px)]") && d.includes('className="flex h-full items-center"'));
  assert.ok(sf.includes("top-[calc(100%-2px)]") && sf.includes("closeMegaSoon") && sf.includes("openMega"));
});
test("progress is time-smoothed (exponential), snaps on load and for reduced motion, and never re-renders React", () => {
  const h = read("../../hooks/shared/useNavScrollProgress.ts");
  assert.ok(h.includes("Math.exp(-dt / TAU_MS)") && h.includes("reduce.matches") && h.includes("style.setProperty(\"--nav-p\""));
  assert.ok(!h.includes("useState"));
  assert.ok(!/\.sf-nav-pill \{[^}]*transition: opacity 90ms/.test(css), "no CSS transition stacked on the per-frame opacity");
});
