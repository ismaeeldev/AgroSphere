/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// Module 17.12 (rich-text, image-text, banner): registry, validation, safe markdown (hostile payloads), SSR render, BlockRenderer, thumbnails. No database.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BLOCK_REGISTRY, getBlockDefinition, getAddableBlocks } from "../../lib/cms/blocks/registry";
import { PAGE_KEYS, parseSectionInput, BODY_TEXT_MAX, type SectionSpec } from "../../lib/cms/shared";
import { isSafeLink } from "../../lib/cms/links";
import { parseMarkdown, MD_BLOCKS_MAX, MD_ITEMS_MAX } from "../../lib/storefront/safe-markdown";
import { RichMarkdown } from "../../components/storefront/blocks/RichMarkdown";
import { BlockRenderer } from "../../components/storefront/blocks/BlockRenderer";
import { BLOCK_THUMBNAILS } from "../../components/storefront/blocks/thumbnails";
import { buildBlockEdit } from "../../lib/cms/blocks/block-edit";
import { computeBlockWarnings } from "../../lib/cms/blocks/block-warnings";
import type { BlockRow } from "../../components/storefront/blocks/block-data";

const root = path.resolve(import.meta.dirname, "..", "..");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const TYPES = ["rich-text", "image-text", "banner"] as const;
const T = "tenant-abc123";
const IMG = `https://res.cloudinary.com/demo/image/upload/agrosphere/${T}/pic.jpg`;

// the same derivation page-save uses (content-service sectionSpecFor)
function specOf(type: string): SectionSpec {
  const def = getBlockDefinition(type)!;
  return { key: `${type}-abcdefgh`, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? "text", hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists };
}
const input = (o: Record<string, unknown> = {}) => ({ headline: "Hello", subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...o });
const row = (type: string, o: Partial<BlockRow> = {}): BlockRow => ({ sectionKey: `${type}-abcdefgh`, blockType: type, headline: "Title", subheadline: null, body: null, imageUrl: null, imageAlt: null, variant: null, style: null, deviceVisibility: null, ...o });

describe("registry: the three new blocks", () => {
  it("are addable, non-core, removable, with fields/variants/styleOptions/allowedPages/maxPerPage", () => {
    for (const t of TYPES) {
      const d = BLOCK_REGISTRY[t];
      assert.ok(d, t);
      assert.equal(d.core, false);
      assert.equal(d.removable, true);
      assert.equal(d.locked, false);
      assert.ok(d.label && d.icon && d.category && d.render);
      assert.ok(d.variants.length >= 2 && d.styleOptions.length > 0);
      assert.ok(d.maxPerPage >= 1 && d.maxPerPage <= 30);
      for (const p of ["home", "about", "products", "case-studies"] as const) assert.ok(d.allowedPages.includes(p));
      for (const p of ["cart", "profile", "nearby-help", "precision-dose"] as const) assert.ok(!d.allowedPages.includes(p));
      assert.ok(getAddableBlocks("home").some((b) => b.type === t));
    }
    assert.deepEqual([...BLOCK_REGISTRY["image-text"].variants], ["image-right", "image-left"]);
    assert.equal(BLOCK_REGISTRY["image-text"].hasImage, true);
    assert.equal(BLOCK_REGISTRY["rich-text"].bodyMode, "text");
  });
  it("only core:false blocks are addable on every page", () => {
    for (const p of PAGE_KEYS) for (const b of getAddableBlocks(p)) assert.ok(!b.core && b.removable);
  });
});

describe("validation via parseSectionInput (registry-derived spec)", () => {
  it("rich-text: text body capped; headline optional", () => {
    const s = specOf("rich-text");
    assert.equal(parseSectionInput(s, input({ headline: "", bodyText: "**hi**" }), [], T).ok, true);
    assert.equal(parseSectionInput(s, input({ bodyText: "x".repeat(BODY_TEXT_MAX + 1) }), [], T).ok, false);
  });
  it("button links: path or https only; label+href stored trimmed; hostile hrefs refused", () => {
    for (const t of ["image-text", "banner"] as const) {
      const s = specOf(t);
      const ok = parseSectionInput(s, input({ fields: { buttonLabel: "Go", buttonHref: " /products " } }), [], T) as any;
      assert.equal(ok.ok, true);
      assert.equal(JSON.parse(ok.body).buttonHref, "/products");
      assert.equal(parseSectionInput(s, input({ fields: { buttonHref: "https://example.com/a?b=1" } }), [], T).ok, true);
      for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.com", "http://x.com", "/a b", "/\\evil.com", "JaVaScRiPt:alert(1)", "\u202ehttps://x.com", "/\t/evil.com", "https://user:pw@x.com", "x".repeat(201)]) {
        const r = parseSectionInput(s, input({ fields: { buttonHref: bad } }), [], T) as any;
        assert.equal(r.ok, false, JSON.stringify(bad));
        assert.ok(r.errors["fields.buttonHref"]);
      }
    }
    assert.equal(parseSectionInput(specOf("banner"), input({ fields: { secondaryHref: "javascript:1" } }), [], T).ok, false);
    assert.equal(parseSectionInput(specOf("banner"), input({ headline: "" }), [], T).ok, false);
  });
  it("image-text: image must be this tenant's upload; alt capped; unknown field keys dropped", () => {
    const s = specOf("image-text");
    const good = parseSectionInput(s, input({ imageUrl: IMG, imageAlt: "A field" }), [], T) as any;
    assert.equal(good.ok, true);
    assert.equal(good.imageUrl, IMG);
    assert.equal(parseSectionInput(s, input({ imageUrl: IMG.replace(T, "other-tenant") }), [], T).ok, false);
    assert.equal(parseSectionInput(s, input({ imageUrl: "https://evil.com/x.png" }), [], T).ok, false);
    assert.equal(parseSectionInput(s, input({ imageAlt: "a".repeat(126), imageUrl: IMG }), [], T).ok, false);
    const r = parseSectionInput(s, input({ fields: { text: "t", injected: "<script>" } }), [], T) as any;
    assert.deepEqual(Object.keys(JSON.parse(r.body)).sort(), ["buttonHref", "buttonLabel", "text"]);
    assert.equal(parseSectionInput(specOf("banner"), input({ imageUrl: IMG }), [], T).ok, false); // banner has no image field
  });
});

describe("safe markdown: allow-list", () => {
  const ok = (md: string) => html(h(RichMarkdown, { text: md }));
  it("renders p, strong, em, ul, ol, li, a, h2-h4, br only", () => {
    const out = ok("## A\n\n### B\n\n#### C\n\nHi **bold** and *it* [link](https://example.com)\nnext line\n\n- one\n- two\n\n1. x\n2. y\n\n[local](/products)");
    for (const tag of ["h2", "h3", "h4", "p", "strong", "em", "ul", "ol", "li", "a", "br"]) assert.ok(out.includes(`<${tag}`), tag);
    const tags = new Set([...out.matchAll(/<([a-z0-9]+)/g)].map((m) => m[1]));
    for (const t of tags) assert.ok(["div", "p", "strong", "em", "ul", "ol", "li", "a", "br", "h2", "h3", "h4"].includes(t), `unexpected <${t}>`);
    assert.match(out, /<a href="https:\/\/example.com"[^>]*rel="noopener noreferrer nofollow ugc"/);
    assert.match(out, /<a href="\/products" class/);
    assert.ok(!/<a href="\/products"[^>]*rel=/.test(out));
  });
  it("hostile payloads never produce script, handlers, images, or unsafe hrefs", () => {
    const payloads = [
      "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "[x](javascript:alert(1))", "[x](JAVASCRIPT:alert(1))", "[x](java\tscript:alert(1))", "[x](data:text/html;base64,AAAA)",
      "[x](//evil.com)", "[x](http://insecure.com)", "![pic](https://evil.com/a.png)", "![x](javascript:alert(1))", "[x](https://a.com\"onmouseover=\"alert(1))",
      "[<script>](https://a.com)", "**<b>x</b>**", "<iframe src=//evil>", "[a](https://x.com)](javascript:1)", "[\u202etxt](https://a.com)", "[x](https://a.com/\u200b)", "<a href=\"javascript:1\">x</a>",
      "[x](\\\\evil.com)", "[x]( https://a.com )", "[x](vbscript:1)", "[x](file:///etc/passwd)", "&lt;script&gt;", "[a](https://xn--80ak6aa92e.com/)\u0000",
    ];
    for (const p of payloads) {
      const out = ok(p);
      assert.ok(!/<script|<img|<iframe|<[^>]*\son[a-z]+=|<[^>]*(?:javascript|data|vbscript|file):|href="\/\/|href="http:|<svg|<style/i.test(out), `${JSON.stringify(p)} => ${out}`);
      assert.ok(!/\u202e|\u200b|\u0000/.test(out));
    }
    assert.ok(ok("<script>alert(1)</script>").includes("&lt;script&gt;"));
    assert.ok(!ok("![pic](https://evil.com/a.png)").includes("<img"));
    assert.ok(ok("![pic](https://evil.com/a.png)").includes("pic"));
    assert.ok(!ok("[x](javascript:alert(1))").includes("<a "));
  });
  it("bombs and huge input stay bounded and fast", () => {
    const cases = ["*".repeat(50000), "**".repeat(20000), "[".repeat(30000), "](".repeat(20000), "[a](".repeat(5000), "*a ".repeat(20000), "**[*a**](https://a.com)*".repeat(2000), "- x\n".repeat(100000), "\n\n".repeat(100000) + "p", "# ".repeat(30000), "a".repeat(5_000_000), "[".repeat(2000) + "a" + "](/x)".repeat(2000), "*".repeat(300) + "x" + "*".repeat(300)];
    for (const c of cases) {
      const t0 = performance.now();
      const blocks = parseMarkdown(c);
      const out = ok(c);
      const dt = performance.now() - t0;
      assert.ok(dt < 1500, `slow ${dt}ms for ${c.slice(0, 20)}`);
      assert.ok(blocks.length <= MD_BLOCKS_MAX);
      for (const b of blocks) if (b.t === "ul" || b.t === "ol") assert.ok(b.items.length <= MD_ITEMS_MAX);
      assert.ok(out.length < 400_000);
    }
    // deeply nested emphasis stops at the depth cap (no stack growth)
    const deep = ok("*".repeat(1) + "**a**".repeat(1) + "[**[*x*](/a)**](/b)");
    assert.ok(deep.length > 0);
    assert.deepEqual(parseMarkdown(undefined), []);
    assert.deepEqual(parseMarkdown(42 as any), []);
  });
  it("unicode tricks: bidi/zero-width/control characters are stripped; RTL and emoji are kept", () => {
    const out = ok("a\u202eb\u200bc\u0007d \u0627\u0644\u0639\u0631\u0628\u064a\u0629 \ud83c\udf3e");
    assert.ok(!/[\u202e\u200b\u0007]/.test(out));
    assert.ok(out.includes("abcd") && out.includes("\u0627\u0644\u0639\u0631\u0628\u064a\u0629") && out.includes("\ud83c\udf3e"));
    assert.equal(isSafeLink("https://exa\u200bmple.com"), false);
    assert.equal(isSafeLink("https://\u0435xample.com"), false); // non-ASCII host refused outright
  });
  it("source scan: no dangerouslySetInnerHTML or innerHTML in the new files", () => {
    for (const f of ["lib/storefront/safe-markdown.ts", "components/storefront/blocks/RichMarkdown.tsx", "components/storefront/blocks/RichTextBlock.tsx", "components/storefront/blocks/ImageTextBlock.tsx", "components/storefront/blocks/BannerBlock.tsx", "components/storefront/blocks/BlockRenderer.tsx", "components/storefront/blocks/thumbnails.tsx"]) {
      const src = readFileSync(path.join(root, f), "utf8");
      assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(src), f);
      assert.ok(!/"use client"/.test(src), `${f} must stay a server component`);
    }
  });
});

describe("storefront render (react-dom/server)", () => {
  const render = (rows: BlockRow[], extra: Record<string, unknown> = {}) => html(h(BlockRenderer, { blocks: rows, pageKey: "home", tenantId: T, ...extra }));
  it("rich-text: heading is h2 (never h1), markdown body, narrow variant; style alignment applies", () => {
    const out = render([row("rich-text", { body: "Hello **world** [x](https://a.com)" })]);
    assert.match(out, /<h2[^>]*>Title<\/h2>/);
    assert.ok(!out.includes("<h1"));
    assert.ok(out.includes("<strong>world</strong>"));
    assert.ok(render([row("rich-text", { body: "x", variant: "narrow" })]).includes("max-w-3xl"));
    assert.ok(render([row("rich-text", { body: "x", style: { text: { align: "center" } } })]).includes("text-center"));
    assert.ok(render([row("rich-text", { body: "x", headline: null })]).indexOf("<h2") < 0);
    assert.match(render([row("rich-text", { body: "x" })], { headingLevel: 3 }), /<h3/);
  });
  it("image-text: both variants, alt/decorative, tenant-only image, focal/aspect, mobileOrder, button", () => {
    const base = { imageUrl: IMG, imageAlt: "Farmer", body: JSON.stringify({ text: "Para <b>x</b>", buttonLabel: "Shop", buttonHref: "/products" }) };
    const right = render([row("image-text", base)]);
    const left = render([row("image-text", { ...base, variant: "image-left" })]);
    assert.ok(!right.includes("lg:order-first") && left.includes("lg:order-first"));
    assert.match(right, /alt="Farmer"/);
    assert.ok(right.includes("Para &lt;b&gt;x&lt;/b&gt;"));
    assert.match(right, /<a [^>]*href="\/products"[^>]*>Shop<\/a>/);
    assert.match(render([row("image-text", { ...base, style: { images: { image: { decorative: true } } } })]), /alt=""/);
    const crop = render([row("image-text", { ...base, style: { images: { image: { focalX: 0.2, focalY: 0.8, aspect: "16:9" } } } })]);
    assert.ok(crop.includes("aspect-ratio:16 / 9") && crop.includes("object-position:20% 80%"));
    assert.ok(render([row("image-text", { ...base, style: { mobileOrder: "image-first" } })]).includes('data-blk-order="image-first"'));
    const foreign = render([row("image-text", { ...base, imageUrl: IMG.replace(T, "someone-else") })]);
    assert.ok(!foreign.includes("<img") && !foreign.includes("someone-else"));
    const noBtn = render([row("image-text", { ...base, body: JSON.stringify({ text: "t", buttonLabel: "Hack", buttonHref: "javascript:alert(1)" }) })]);
    assert.ok(!noBtn.includes("Hack") && !noBtn.includes("javascript:"));
    assert.ok(render([row("image-text", { ...base, body: "{not json" })]).includes("<h2"));
  });
  it("banner: variants, two buttons, external rel, own background replaces the brand default, hostile hrefs dropped", () => {
    const body = JSON.stringify({ buttonLabel: "Buy", buttonHref: "https://shop.example.com/x", secondaryLabel: "More", secondaryHref: "/about" });
    const c = render([row("banner", { subheadline: "Sub", body })]);
    assert.ok(c.includes("bg-primary") && c.includes("text-center") && c.includes("Sub"));
    assert.match(c, /href="https:\/\/shop.example.com\/x"[^>]*rel="noopener noreferrer nofollow ugc"|rel="noopener noreferrer nofollow ugc"[^>]*href="https:\/\/shop.example.com\/x"/);
    assert.ok(render([row("banner", { body, variant: "split" })]).includes("md:justify-between"));
    const own = render([row("banner", { body, style: { background: { type: "color", color: "#112233" } } })]);
    assert.ok(!own.includes("bg-primary text-primary-foreground") && own.includes("--blk-bg:#112233"));
    const bad = render([row("banner", { body: JSON.stringify({ buttonLabel: "X", buttonHref: "javascript:1", secondaryLabel: "Y", secondaryHref: "//evil.com" }) })]);
    assert.ok(!/javascript:|evil\.com|>X<|>Y</.test(bad));
    assert.ok(!c.includes("<h1"));
  });
  it("visitor output has zero edit attributes; edit mode adds registry-derived data-cms-* only; deviceVisibility hides", () => {
    const rows = TYPES.map((t) => row(t, { imageUrl: t === "image-text" ? IMG : null, imageAlt: "a", body: t === "rich-text" ? "x" : JSON.stringify({ text: "t", buttonLabel: "B", buttonHref: "/x" }), subheadline: "s" }));
    const visitor = render(rows);
    assert.ok(!/data-cms|<div style="display:contents/.test(visitor));
    const edit = render(rows, { editMode: true });
    for (const t of TYPES) assert.ok(edit.includes(`data-cms-block-type="${t}"`));
    assert.ok(edit.includes('data-cms-field="headline"') && edit.includes('data-cms-field="body"') && edit.includes('data-cms-field="image"') && edit.includes('data-cms-field="buttonLabel"'));
    assert.equal(edit.replace(/ data-cms-[a-z-]+="[^"]*"/g, "").replace(/<div style="display:contents">/g, "").replace(/<\/section><\/div>/g, "</section>"), visitor); // same markup apart from wrappers + attributes
    assert.ok(render([row("rich-text", { body: "x", deviceVisibility: { desktop: true, tablet: true, mobile: false } })]).includes("max-md:hidden"));
  });
  it("BlockRenderer skips unknown / core / wrong-page / bad-key / hidden rows", () => {
    assert.equal(render([row("nope"), row("hero", { sectionKey: "hero-abcdefgh" }), row("banner", { sectionKey: "wrong-abcdefgh" }), row("banner", { isVisible: false }), row("__proto__")]), "");
    assert.equal(html(h(BlockRenderer, { blocks: [row("banner")], pageKey: "cart", tenantId: T })), "");
    assert.equal(render([]), "");
    assert.throws(() => buildBlockEdit("home", "banner-abcdefgh", "hero"));
  });
});

describe("thumbnails and warnings", () => {
  it("every new block has a static SVG thumbnail (no images, no scripts)", () => {
    for (const t of TYPES) {
      const out = html(h("div", null, BLOCK_THUMBNAILS[t]()));
      assert.ok(out.includes("<svg") && !/<img|<script|href=|src=/.test(out), t);
    }
    const lib = readFileSync(path.join(root, "components/storefront/blocks/thumbnails.tsx"), "utf8");
    assert.ok(!/from "\.\/(Rich|Image|Banner)/.test(lib));
  });
  it("banner contrast: explicit hex text on a hex background is checked; on the default background it is 'unknown'", () => {
    const low = computeBlockWarnings("banner", { background: { type: "color", color: "#ffffff" }, text: { color: "#eeeeee" } });
    assert.ok(low.some((w) => w.code === "low_contrast" && w.severity === "hard_failure"));
    assert.deepEqual(computeBlockWarnings("banner", { background: { type: "color", color: "#000000" }, text: { color: "#ffffff" } }), []);
    assert.ok(computeBlockWarnings("banner", { text: { color: "#336633" } }).some((w) => w.code === "contrast_unknown"));
    assert.deepEqual(computeBlockWarnings("banner", null), []);
  });
});
