/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// Module 17.12 second batch (gallery, faq, feature-cards, quotes, video, product-highlights, contact-info, divider): registry, validation (hostile payloads),
// SSR render, video URL parsing + CSP, thumbnails, forms mapping. No database.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getBlockDefinition, getAddableBlocks } from "../../lib/cms/blocks/registry";
import { parseSectionInput, type SectionSpec } from "../../lib/cms/shared";
import { parseVideoUrl, videoEmbedUrl, isValidEmail, isValidPhone } from "../../lib/cms/blocks/field-validators";
import { buildCspHeader } from "../../lib/csp";
import { BlockRenderer } from "../../components/storefront/blocks/BlockRenderer";
import { ProductHighlightsView, productIdsOf } from "../../components/storefront/blocks/ProductHighlightsBlock";
import { faqJsonLd } from "../../components/storefront/blocks/FaqBlock";
import { BLOCK_THUMBNAILS } from "../../components/storefront/blocks/thumbnails";
import { computePageBlockWarnings } from "../../lib/cms/blocks/page-warnings";
import { buildBlockEdit } from "../../lib/cms/blocks/block-edit";
import type { BlockRow } from "../../components/storefront/blocks/block-data";

const root = path.resolve(import.meta.dirname, "..", "..");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const TYPES = ["gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"] as const;
const T = "tenant-abc123";
const IMG = (n = "pic") => `https://res.cloudinary.com/demo/image/upload/agrosphere/${T}/${n}.jpg`;
const ICONS = ["Sprout", "Leaf"];
function specOf(type: string): SectionSpec {
  const def = getBlockDefinition(type)!;
  return { key: `${type}-abcdefgh`, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? "text", hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists };
}
const input = (o: Record<string, unknown> = {}) => ({ headline: "Hello", subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...o });
const row = (type: string, o: Partial<BlockRow> = {}): BlockRow => ({ sectionKey: `${type}-abcdefgh`, blockType: type, headline: "Title", subheadline: null, body: null, imageUrl: null, imageAlt: null, variant: null, style: null, deviceVisibility: null, ...o });
const render = (rows: BlockRow[], extra: Record<string, unknown> = {}) => html(h(BlockRenderer, { blocks: rows, pageKey: "home", tenantId: T, ...extra }));
const body = (o: unknown) => JSON.stringify(o);
const VID = "dQw4w9WgXcQ";

describe("registry: the eight second-batch blocks", () => {
  it("addable, non-core, removable, with limits", () => {
    const caps: Record<string, number> = { gallery: 12, faq: 15, "feature-cards": 6, quotes: 9, "product-highlights": 8 };
    for (const t of TYPES) {
      const d = getBlockDefinition(t)!;
      assert.ok(d && !d.core && d.removable && !d.locked && d.render === t && d.label && d.icon && d.variants.length >= 1 && d.maxPerPage >= 1 && d.maxPerPage <= 30, t);
      assert.ok(d.allowedPages.includes("home") && !d.allowedPages.includes("cart") && !d.allowedPages.includes("checkout"));
      assert.ok(getAddableBlocks("home").some((b) => b.type === t));
      assert.ok(typeof BLOCK_THUMBNAILS[t] === "function", `thumbnail ${t}`);
      assert.doesNotThrow(() => buildBlockEdit("home", `${t}-abcdefgh`, t));
    }
    for (const [t, n] of Object.entries(caps)) assert.equal(getBlockDefinition(t)!.fields.lists[0].max, n, t);
    assert.equal(getBlockDefinition("faq")!.maxPerPage, 1);
  });
  it("thumbnails are static SVG (no scripts, images, foreign content)", () => {
    for (const t of TYPES) {
      const out = html(BLOCK_THUMBNAILS[t]() as React.ReactElement);
      assert.ok(out.startsWith("<svg") && !/<script|<image|<foreignObject|href=/i.test(out), t);
    }
  });
});

describe("validation via parseSectionInput", () => {
  it("lists are capped server-side", () => {
    const gal = specOf("gallery");
    const imgs = (n: number) => Array.from({ length: n }, (_, i) => ({ image: IMG(`p${i}`), alt: "a", decorative: "" }));
    assert.equal(parseSectionInput(gal, input({ lists: { images: imgs(12) } }), [], T).ok, true);
    assert.equal(parseSectionInput(gal, input({ lists: { images: imgs(13) } }), [], T).ok, false);
    const faq = specOf("faq");
    assert.equal(parseSectionInput(faq, input({ lists: { items: Array.from({ length: 16 }, () => ({ question: "q", answer: "a" })) } }), [], T).ok, false);
    assert.equal(parseSectionInput(specOf("feature-cards"), input({ lists: { items: Array.from({ length: 7 }, () => ({ icon: "Sprout", title: "t", text: "x", href: "" })) } }), ICONS, T).ok, false);
    assert.equal(parseSectionInput(specOf("quotes"), input({ lists: { items: Array.from({ length: 10 }, () => ({ text: "x", name: "n", role: "r", photo: "" })) } }), [], T).ok, false);
    assert.equal(parseSectionInput(specOf("product-highlights"), input({ lists: { items: Array.from({ length: 9 }, () => ({ productId: "abcdefgh1" })) } }), [], T).ok, false);
  });
  it("gallery: only this tenant's images; hostile urls refused; text fields capped", () => {
    const s = specOf("gallery");
    for (const bad of [IMG().replace(T, "other-tenant"), "https://evil.com/a.png", "javascript:alert(1)", "data:image/svg+xml,<svg/>", "//evil.com/a.png", "http://res.cloudinary.com/x/agrosphere/" + T + "/a.png"]) {
      const r = parseSectionInput(s, input({ lists: { images: [{ image: bad, alt: "a", decorative: "" }] } }), [], T) as any;
      assert.equal(r.ok, false, bad);
    }
    assert.equal(parseSectionInput(s, input({ lists: { images: [{ image: IMG(), alt: "a".repeat(126), decorative: "" }] } }), [], T).ok, false);
  });
  it("feature-cards: icon from the enum, link validated", () => {
    const s = specOf("feature-cards");
    const item = (o: object) => input({ lists: { items: [{ icon: "Sprout", title: "t", text: "x", href: "", ...o }] } });
    assert.equal(parseSectionInput(s, item({ href: " /products " }), ICONS, T).ok, true);
    assert.equal(parseSectionInput(s, item({ icon: "constructor" }), ICONS, T).ok, false);
    for (const bad of ["javascript:alert(1)", "//evil.com", "http://x.com", "data:text/html,x"]) assert.equal(parseSectionInput(s, item({ href: bad }), ICONS, T).ok, false, bad);
  });
  it("quotes: photo must be a tenant image", () => {
    const s = specOf("quotes");
    const q = (photo: string) => input({ lists: { items: [{ text: "x", name: "n", role: "r", photo }] } });
    assert.equal(parseSectionInput(s, q(IMG()), [], T).ok, true);
    assert.equal(parseSectionInput(s, q("https://evil.com/p.png"), [], T).ok, false);
  });
  it("video: only YouTube/Vimeo links are stored", () => {
    const s = specOf("video");
    const v = (url: string) => parseSectionInput(s, input({ fields: { url } }), [], T) as any;
    assert.equal(v(`https://youtu.be/${VID}`).ok, true);
    assert.equal(v("").ok, true);
    for (const bad of ["https://evil.com/watch?v=" + VID, "javascript:alert(1)", `http://youtu.be/${VID}`, `https://youtu.be.evil.com/${VID}`, `https://evil.com/youtube.com/watch?v=${VID}`, `https://user@youtu.be/${VID}`, "https://www.youtube.com/watch?v=short", `https://youtu.be/${VID}\u202e`, `https://youtu.be/${VID} onload=1`, "https://vimeo.com/abc", "https://player.vimeo.com/video/12", "data:text/html,<iframe>", "https://youtube.com.evil.com/embed/" + VID, "https://www.youtube.com/@channel"]) assert.equal(v(bad).ok, false, bad);
  });
  it("contact-info: phone/email validated", () => {
    const s = specOf("contact-info");
    const c = (o: object) => parseSectionInput(s, input({ fields: o }), [], T).ok;
    assert.equal(c({ phone: "+92 300-1234567", email: "a@b.pk", address: "1 Main St", hours: "Mon-Fri" }), true);
    for (const bad of [{ phone: "javascript:1" }, { phone: "12" }, { email: "a@b" }, { email: "x@y.com?cc=evil@z.com" }, { email: "a b@c.com" }, { phone: "<script>" }]) assert.equal(c(bad), false, JSON.stringify(bad));
  });
  it("divider: no content fields; headline optional", () => {
    assert.equal(parseSectionInput(specOf("divider"), input({ headline: "" }), [], T).ok, true);
  });
});

describe("video url parsing and embed", () => {
  it("normalises every accepted form to the same server-built embed", () => {
    for (const u of [`https://www.youtube.com/watch?v=${VID}&t=30s&list=x`, `https://youtu.be/${VID}?si=abc`, `https://youtube.com/embed/${VID}`, `https://m.youtube.com/shorts/${VID}`, `https://www.youtube-nocookie.com/embed/${VID}`]) {
      const r = parseVideoUrl(u);
      assert.deepEqual(r, { provider: "youtube", id: VID }, u);
      assert.equal(videoEmbedUrl(r!), `https://www.youtube-nocookie.com/embed/${VID}?rel=0`);
    }
    assert.equal(videoEmbedUrl(parseVideoUrl("https://vimeo.com/123456789")!), "https://player.vimeo.com/video/123456789?dnt=1");
    assert.equal(videoEmbedUrl(parseVideoUrl("https://player.vimeo.com/video/123456789?h=abc")!), "https://player.vimeo.com/video/123456789?dnt=1");
  });
  it("refuses everything else, including non-strings", () => {
    for (const bad of [null, undefined, 5, {}, "", " ", "https://youtu.be/", `https://youtu.be/${VID}/extra`, `https://youtu.be:8080/${VID}`, `HTTPS://EVIL.COM/${VID}`, "https://bit.ly/abc", "https://vimeo.com/channels/staffpicks/123456", "ftp://youtu.be/" + VID]) assert.equal(parseVideoUrl(bad as any), null, String(bad));
    assert.equal(isValidEmail("a@b.co"), true);
    assert.equal(isValidPhone("(042) 111-222"), true);
  });
  it("the render never contains the client URL, only the rebuilt hosts", () => {
    const evil = `https://www.youtube.com/watch?v=${VID}&x="onload="alert(1)`;
    const evilOut = render([row("video", { body: body({ url: evil }) })]);
    assert.ok(!evilOut.includes("onload") && evilOut.includes(`watch?v=${VID}"`), "extra params are dropped, the link is rebuilt");
    const out = render([row("video", { body: body({ url: `https://youtu.be/${VID}?si=zzz`, videoTitle: "Tour" }) })]);
    assert.ok(out.includes("Play video: Tour") && out.includes("Watch on YouTube") && !out.includes("<iframe"), "click-to-load: no iframe in the initial HTML");
    assert.ok(!out.includes("si=zzz"));
    assert.equal(render([row("video", { body: body({ url: "https://evil.com/x" }) })]), "");
    const src = readFileSync(path.join(root, "components/storefront/blocks/VideoPlayer.tsx"), "utf8");
    assert.match(src, /loading="lazy"/);
    assert.match(src, /title=\{title\}/);
  });
});

describe("CSP frame-src for video", () => {
  const dir = (iface: any, o: any = {}) => buildCspHeader("N", iface, { dev: false, ...o }).split("; ").find((d) => d.startsWith("frame-src"))!;
  it("storefront gets exactly the two privacy-enhanced hosts; every other interface is unchanged", () => {
    assert.equal(dir("storefront"), "frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
    assert.equal(dir("dashboard"), "frame-src 'none'");
    assert.equal(dir("super-admin"), "frame-src 'none'");
    assert.equal(dir("marketing"), "frame-src https://challenges.cloudflare.com");
  });
  it("no other directive of any interface changed (only frame-src differs from a build without the hosts)", () => {
    const src = readFileSync(path.join(root, "lib/csp.ts"), "utf8");
    assert.equal((src.match(/VIDEO_FRAME_HOSTS/g) ?? []).length, 2); // definition + the single storefront push
    const strip = (iface: any) => buildCspHeader("N", iface, { dev: false }).split("; ").filter((d) => !d.startsWith("frame-src")).join("; ");
    for (const i of ["storefront", "dashboard", "super-admin", "marketing"]) assert.ok(!strip(i).includes("youtube") && !strip(i).includes("vimeo"), i);
    assert.match(buildCspHeader("N", "storefront", { dev: false }), /script-src 'self' 'nonce-N' 'strict-dynamic'; /);
  });
});

describe("storefront render", () => {
  it("gallery: only tenant images, alt or decorative, lazy, lightbox button, capped at 12", () => {
    const imgs = Array.from({ length: 14 }, (_, i) => ({ image: IMG(`p${i}`), alt: `Alt ${i}`, decorative: i === 1 ? "1" : "" }));
    imgs.push({ image: "https://evil.com/x.png", alt: "evil", decorative: "" });
    const out = render([row("gallery", { body: body({ images: imgs }), variant: "cols-4" })]);
    assert.equal((out.match(/<img/g) ?? []).length, 12);
    assert.ok(!out.includes("evil.com") && out.includes('alt="Alt 0"') && out.includes('alt=""') && out.includes("lg:grid-cols-4"));
    assert.ok(out.includes('loading="lazy"') && out.includes("Enlarge image") && /<h2[^>]*>Title/.test(out));
    assert.equal(render([row("gallery", { body: body({ images: [] }) })]), "");
    assert.equal(render([row("gallery", { body: "not json" })]), "");
  });
  it("faq: native details, markdown answers safe, JSON-LD escaped and capped at 15", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ question: `Q${i} </script><script>alert(1)`, answer: i === 0 ? "**bold** [x](javascript:alert(1)) <img src=x onerror=1>" : `A${i}` }));
    const out = render([row("faq", { body: body({ items }) })]);
    assert.ok(out.includes("<details") && out.includes("<summary") && !out.includes("<h1"));
    assert.ok(!/<script>alert|<img|href="javascript/i.test(out));
    const ld = out.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)!;
    assert.ok(ld && !ld[1].includes("<"));
    assert.equal(JSON.parse(ld[1]).mainEntity.length, 15);
    assert.equal(JSON.parse(ld[1])["@type"], "FAQPage");
    assert.equal(faqJsonLd([{ question: "", answer: "x" }]), null);
    const edit = render([row("faq", { body: body({ items: items.slice(0, 3) }) })], { editMode: true });
    assert.ok(!edit.includes("ld+json") && edit.includes("data-cms-block"));
  });
  it("feature-cards: icon fallback, safe links, external rel, no raw html", () => {
    const items = [{ icon: "constructor", title: "<b>A</b>", text: "t", href: "https://x.com" }, { icon: "Sprout", title: "B", text: "", href: "javascript:alert(1)" }, { icon: "Leaf", title: "C", text: "c", href: "/products" }];
    const out = render([row("feature-cards", { body: body({ items }) })]);
    assert.ok(out.includes("&lt;b&gt;A") && !out.includes("<b>A") && !out.includes("javascript:"));
    assert.match(out, /href="https:\/\/x.com"[^>]*rel="noopener noreferrer nofollow ugc"/);
    assert.ok(out.includes('href="/products"') && /<h3/.test(out));
  });
  it("quotes: plain text only, tenant photo only", () => {
    const out = render([row("quotes", { body: body({ items: [{ text: "**x** <script>1</script>", name: "N", role: "R", photo: IMG() }, { text: "y", name: "", role: "", photo: "https://evil.com/p.png" }, { text: "", name: "skip" }] }) })]);
    assert.ok(out.includes("**x** &lt;script&gt;") && !out.includes("<strong>") && !out.includes("evil.com") && !out.includes("skip"));
    assert.equal((out.match(/<blockquote/g) ?? []).length, 2);
    assert.equal(render([row("quotes", { body: body({ items: [] }) })]), "");
  });
  it("contact-info: tel/mailto only for valid values; RTL/emoji kept", () => {
    const out = render([row("contact-info", { body: body({ address: "ڈیرہ \ud83c\udf3e", phone: "+92 300 1234567", email: "a@b.pk", hours: "Mon" }) })]);
    assert.ok(out.includes('href="tel:+923001234567"') && out.includes('href="mailto:a@b.pk"') && out.includes("\ud83c\udf3e") && out.includes("<address"));
    const bad = render([row("contact-info", { body: body({ phone: "javascript:alert(1)", email: "x@y.com?bcc=evil@z.com", address: "<script>" }) })]);
    assert.ok(!bad.includes("tel:") && !bad.includes("mailto:") && bad.includes("&lt;script&gt;"));
  });
  it("divider: all variants; no content rendered", () => {
    assert.ok(render([row("divider", { variant: "line" })]).includes("<hr"));
    assert.ok(render([row("divider", { variant: "dots" })]).includes('role="separator"'));
    assert.ok(render([row("divider", { variant: "space" })]).includes('aria-hidden="true"'));
    assert.ok(render([row("divider", { variant: "bogus" })]).includes("<hr"));
  });
  it("product-highlights: ids sanitised; view skips empty; names escaped", () => {
    assert.deepEqual(productIdsOf(body({ items: [{ productId: "abcdefgh1" }, { productId: "abcdefgh1" }, { productId: "../../x" }, { productId: "ABCDEFGH" }, { productId: "a'b" }] })), ["abcdefgh1"]);
    const r = row("product-highlights");
    assert.equal(html(h(ProductHighlightsView, { row: r, products: [] })), "");
    const out = html(h(ProductHighlightsView, { row: r, products: [{ id: "abcdefgh1", name: "<i>Neem</i>", priceLabel: "$5.00", image: null }] }));
    assert.ok(out.includes("&lt;i&gt;Neem") && out.includes("/products/") && out.includes("$5.00") && /<h3/.test(out));
  });
  it("edit mode adds data-cms only; visitor output has none; deviceVisibility applies", () => {
    for (const t of ["contact-info", "feature-cards", "divider"] as const) {
      const r = row(t, { body: body({ address: "x", items: [{ icon: "Sprout", title: "x", text: "y" }] }) });
      assert.ok(!render([r]).includes("data-cms"));
      assert.ok(render([r], { editMode: true }).includes('data-cms-block-type="' + t + '"'));
    }
    assert.ok(render([row("divider", { deviceVisibility: { desktop: true, tablet: true, mobile: false } })]).includes("max-md:hidden"));
  });
  it("source scan: only the lightbox and video poster are client components; no innerHTML", () => {
    const client = ["GalleryLightbox.tsx", "VideoPlayer.tsx"];
    for (const f of ["GalleryBlock", "GalleryLightbox", "FaqBlock", "FeatureCardsBlock", "QuotesBlock", "VideoBlock", "VideoPlayer", "ProductHighlightsBlock", "ContactInfoBlock", "DividerBlock", "BlockHeading"]) {
      const file = `${f}.tsx`;
      const src = readFileSync(path.join(root, "components/storefront/blocks", file), "utf8");
      assert.equal(/^"use client"/.test(src), client.includes(file), file);
      assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(src), file);
    }
    assert.ok(!/<iframe/.test(readFileSync(path.join(root, "components/storefront/blocks/VideoBlock.tsx"), "utf8")));
  });
});

describe("page warnings and forms", () => {
  it("more than 2 videos warns; sparse gallery/faq hint", () => {
    const v = (n: number) => Array.from({ length: n }, () => ({ type: "video" }));
    assert.equal(computePageBlockWarnings(v(2)).length, 0);
    assert.equal(computePageBlockWarnings(v(3))[0].code, "too_many_videos");
    assert.equal(computePageBlockWarnings([{ type: "gallery", body: body({ images: [{}] }) }])[0].code, "gallery_few_images");
  });
  it("every type has an inspector form registered", () => {
    const src = readFileSync(path.join(root, "components/dashboard/editor/inspector/blocks/index.tsx"), "utf8");
    for (const t of TYPES) assert.ok(src.includes(t === "faq" || t === "video" || t === "gallery" || t === "quotes" || t === "divider" ? `${t}:` : `"${t}":`), t);
  });
});
