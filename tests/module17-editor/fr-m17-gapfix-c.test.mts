// Gaps C (storefront/registry side): image + page warnings, variant labels, responsive render, announcement-bar contrast, heading font. No database.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { galleryItemsMissingAlt } from "../../lib/cms/image-warnings";
import { computePageBlockWarnings } from "../../lib/cms/blocks/page-warnings";
import { listBlockDefinitions } from "../../lib/cms/blocks/registry";
import { VARIANT_LABELS, variantLabel } from "../../lib/cms/blocks/variant-labels";
import { BlockRenderer } from "../../components/storefront/blocks/BlockRenderer";
import type { BlockRow } from "../../components/storefront/blocks/block-data";

const root = path.resolve(import.meta.dirname, "..", "..");
const src = (p: string) => readFileSync(path.join(root, p), "utf8");
const T = "tenant-abc123";
const row = (type: string, o: Partial<BlockRow> = {}): BlockRow => ({ sectionKey: `${type}-abcdefgh`, blockType: type, headline: "Title", subheadline: null, body: null, imageUrl: null, imageAlt: null, variant: null, style: null, deviceVisibility: null, ...o });
const render = (rows: BlockRow[]) => renderToStaticMarkup(React.createElement(BlockRenderer, { blocks: rows, pageKey: "home", tenantId: T }));

describe("gap 1: alt text and page warnings", () => {
  it("gallery items without alt and not decorative are counted", () => {
    const body = JSON.stringify({ images: [{ image: "a", alt: "", decorative: "" }, { image: "b", alt: "ok" }, { image: "c", alt: "", decorative: "1" }, { image: "", alt: "" }] });
    assert.deepEqual(galleryItemsMissingAlt(body), ["a"]);
    assert.deepEqual(galleryItemsMissingAlt("not json"), []);
    assert.deepEqual(galleryItemsMissingAlt(null), []);
  });
  it("image warnings query covers every row with an imageUrl (image-text, hero, any hasImage block) plus galleries", () => {
    const s = src("lib/cms/image-warnings.ts");
    assert.match(s, /imageUrl: \{ not: null \}/);
    assert.match(s, /blockType: "gallery"/);
    assert.match(s, /isImageDecorative/);
  });
  it("feature cards, gallery, faq under 3 and more than 2 videos warn; counts at the minimum do not", () => {
    const b = (type: string, o: unknown) => ({ type, body: JSON.stringify(o) });
    assert.equal(computePageBlockWarnings([b("feature-cards", { items: [{}, {}] })])[0].code, "feature_cards_few_items");
    assert.equal(computePageBlockWarnings([b("feature-cards", { items: [{}, {}, {}] }), b("gallery", { images: [{}, {}, {}] }), b("faq", { items: [{}, {}, {}] })]).length, 0);
    assert.equal(computePageBlockWarnings([b("faq", { items: [] })])[0].code, "faq_few_items");
    assert.equal(computePageBlockWarnings([{ type: "video" }, { type: "video" }, { type: "video" }])[0].code, "too_many_videos");
    assert.equal(computePageBlockWarnings([{ type: "feature-cards", isVisible: false, body: "{}" }]).length, 0);
  });
  it("preview-publish wires the page warnings and reports missingAlt", () => {
    const s = src("lib/cms/preview-publish.ts");
    assert.match(s, /computePageBlockWarnings\(effective\)/);
    assert.match(s, /missingAlt: img\.missingAlt/);
  });
});

describe("gap 2: variant labels", () => {
  it("every registry variant has a human label (no raw ids)", () => {
    for (const d of listBlockDefinitions()) {
      if (d.core) continue;
      for (const v of d.variants) {
        const l = VARIANT_LABELS[d.type]?.[v];
        assert.ok(l, `${d.type}/${v}`);
        assert.notEqual(l, v);
      }
    }
    assert.equal(variantLabel("gallery", "cols-3"), "3 columns");
    assert.equal(variantLabel("x", "some-new_one"), "Some new one");
  });
});

describe("gap 3: responsive overrides and mobileOrder reach the later blocks", () => {
  const style = { mobileOrder: "image-first", responsive: { mobile: { text: { align: "center" }, spacing: { top: "none" } } } };
  for (const t of ["image-text", "banner", "contact-info"]) {
    it(`${t}: wrapper carries the mobile override class; unstyled markup has none`, () => {
      const body = JSON.stringify({ text: "x", address: "a street", buttonLabel: "Go", buttonHref: "/products" });
      const styled = render([row(t, { body, style })]);
      assert.match(styled, /data-blk-order="image-first"/);
      assert.match(styled, /max-md:text-center|text-center/);
      const plain = render([row(t, { body })]);
      assert.ok(!/data-blk-order|max-md:/.test(plain));
    });
  }
});

// WCAG contrast from CSS tokens (oklch -> sRGB)
function oklch(v: string): [number, number, number] {
  const m = v.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)/);
  assert.ok(m, v);
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s].map((x) => Math.min(1, Math.max(0, x))) as [number, number, number];
}
const lum = ([r, g, b]: [number, number, number]) => { const f = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055); const lin = (c: number) => { const e = f(c); return e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4; }; return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const ratio = (a: [number, number, number], b: [number, number, number]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function tokens(block: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) o[m[1]] = m[2].trim();
  return o;
}
describe("gap 7: announcement bar variants meet 4.5:1 in light and dark", () => {
  const css = src("app/globals.css");
  const light = tokens(css.slice(css.indexOf(":root {"), css.indexOf("\n.dark {")));
  const dark = { ...light, ...tokens(css.slice(css.indexOf("\n.dark {"), css.indexOf("\n.dark {") + 3000).split("\n}")[0]) };
  for (const [name, t] of [["light", light], ["dark", dark]] as const) {
    it(`${name}: offer, warning, info`, () => {
      assert.ok(ratio(oklch(t["accent"]), oklch(t["accent-foreground"])) >= 4.5, `offer ${ratio(oklch(t["accent"]), oklch(t["accent-foreground"]))}`);
      assert.ok(ratio(oklch(t["warning"]), oklch(t["warning-foreground"])) >= 4.5, "warning");
      const p = oklch(t["primary"]).map((c) => c * 0.64) as [number, number, number]; // primary-glass = 64% primary + black (linear-light approx is conservative enough for white text)
      assert.ok(ratio(p, [1, 1, 1]) >= 4.5, `info ${ratio(p, [1, 1, 1])}`);
    });
  }
});

describe("gap 8: heading font flash", () => {
  it("Lora uses display swap and stays out of the preload list on purpose", () => {
    const s = src("lib/theme/fonts.ts");
    assert.match(s, /display: "swap"/);
    assert.match(s, /preload: false/);
  });
});

describe("gap 5: returns empty-state is a registry text section with the identical built-in text", () => {
  it("registry exposes it; page falls back to the exact literal", () => {
    const s = src("app/(storefront)/returns/page.tsx");
    assert.match(s, /NO_POLICY_DEFAULT = "This store has not published a shipping or returns policy yet\. Please ask the store before you order\."/);
    assert.match(s, /copy\["empty-state"\]\?\.headline \?\? NO_POLICY_DEFAULT/);
    const rg = src("lib/cms/blocks/registry.ts");
    assert.match(rg, /returns: \[[\s\S]*?textSlot\("empty-state"/);
  });
  it("stale comment paths in lib/cms point at the moved tests", () => {
    for (const f of ["lib/cms/page-coverage.ts", "lib/cms/shared.ts", "lib/cms/custom-pages-shared.ts"]) assert.ok(!/tests\/(cms-page-coverage|fr-m17-custom-pages)\.test/.test(src(f)), f);
  });
});
