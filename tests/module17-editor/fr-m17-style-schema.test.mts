// Module 17.7 / 17.8 (server/lib/storefront side): the strict style schema, injection resistance, contrast math, warnings, token -> class rendering, device visibility.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseBlockStyle, parseSectionInput, parseDeviceVisibility } from "../../lib/cms/shared.ts";
import { getSectionSpec } from "../../lib/cms/blocks/registry.ts";
import { parseStyle, computeStyleWarnings, contrastRatio, blendHex, autoForeground, STYLE_MAX_BYTES, COLOR_TOKENS, SPACING_TOKENS, ALIGN_TOKENS, WIDTH_TOKENS } from "../../lib/cms/style-schema.ts";
import { blockStyleProps, deviceVisibilityClass } from "../../lib/storefront/block-style.ts";
import { EditableBlock } from "../../components/storefront/edit/EditableBlock.tsx";

const T = "tenant123";
const IMG = `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/${T}/cms/a.jpg`;
const OTHER = `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/othertenant/cms/a.jpg`;
const ok = (v: unknown, t?: string) => parseBlockStyle(v, t).ok;

test("existing behaviour: {} accepted, NULL handled by callers, non-objects refused", () => {
  assert.equal(ok({}), true);
  for (const bad of [null, undefined, [], "x", 5, true]) assert.equal(ok(bad), false);
  assert.deepEqual(parseBlockStyle({}), { ok: true, value: {} });
});

test("every valid token is accepted", () => {
  for (const c of COLOR_TOKENS) assert.equal(ok({ background: { type: "color", color: { token: c } }, text: { color: { token: c } }, button: { color: { token: c } } }), true, c);
  for (const t of SPACING_TOKENS) assert.equal(ok({ spacing: { top: t, bottom: t } }), true);
  for (const t of ALIGN_TOKENS) assert.equal(ok({ text: { align: t } }), true);
  for (const t of WIDTH_TOKENS) assert.equal(ok({ width: t }), true);
  for (const t of ["sm", "md", "lg", "xl"]) assert.equal(ok({ text: { size: t } }), true);
  for (const t of ["none", "md", "lg"]) assert.equal(ok({ radius: t }), true);
  for (const t of ["solid", "outline", "ghost"]) assert.equal(ok({ button: { variant: t, color: "#12ab34" } }), true);
  assert.equal(ok({ text: { color: "auto" } }), true);
  assert.equal(ok({ background: { type: "image", imageUrl: IMG, overlay: { color: "#000000", opacity: 0.9 }, position: { x: 0, y: 1 }, size: "contain", fixed: true } }, T), true);
  assert.equal(ok({ images: { image: { focalX: 0.2, focalY: 1, aspect: "16:9" } } }), true);
  assert.equal(ok({ responsive: { tablet: { text: { align: "left" }, spacing: { top: "sm" }, width: "wide", button: { variant: "ghost" } }, mobile: { width: "full" } }, mobileOrder: "image-first" }), true);
});

const PAYLOADS = ["red;background:url(//evil)", "</style><script>alert(1)</script>", "javascript:alert(1)", "expression(alert(1))", "url(//evil)", "#12345", "#12345g", "#ff0000;x", "red", "A".repeat(5000), "__proto__", "var(--x)", "0", "1e999"];
test("injection payloads are rejected on every token path", () => {
  const paths: ((p: unknown) => unknown)[] = [
    (p) => ({ background: { type: "color", color: p } }),
    (p) => ({ background: { type: "color", color: { token: p } } }),
    (p) => ({ background: { type: p } }),
    (p) => ({ background: { type: "image", imageUrl: p } }),
    (p) => ({ background: { type: "image", imageUrl: IMG, overlay: { color: p, opacity: 0.5 } } }),
    (p) => ({ background: { type: "image", imageUrl: IMG, overlay: { color: "#000000", opacity: p } } }),
    (p) => ({ background: { type: "image", imageUrl: IMG, position: { x: p, y: 0 } } }),
    (p) => ({ background: { type: "color", size: p } }),
    (p) => ({ background: { type: "color", fixed: p } }),
    (p) => ({ text: { color: p } }),
    (p) => ({ text: { align: p } }),
    (p) => ({ text: { size: p } }),
    (p) => ({ spacing: { top: p } }),
    (p) => ({ spacing: { bottom: p } }),
    (p) => ({ width: p }),
    (p) => ({ radius: p }),
    (p) => ({ button: { variant: p } }),
    (p) => ({ button: { color: p } }),
    (p) => ({ images: { [p as string]: { focalX: 0, focalY: 0 } } }),
    (p) => ({ images: { image: { focalX: p, focalY: 0 } } }),
    (p) => ({ images: { image: { focalX: 0, focalY: 0, aspect: p } } }),
    (p) => ({ responsive: { tablet: { text: { align: p } } } }),
    (p) => ({ responsive: { mobile: { spacing: { top: p } } } }),
    (p) => ({ responsive: { mobile: { width: p } } }),
    (p) => ({ responsive: { tablet: { button: { variant: p } } } }),
    (p) => ({ mobileOrder: p }),
    (p) => ({ [p as string]: 1 }),
  ];
  for (const mk of paths) for (const p of PAYLOADS) {
    if (typeof p === "string" && /^[a-z][A-Za-z0-9]{0,31}$/.test(p) && mk(p) && "images" in (mk(p) as object) && p !== "__proto__") continue; // "red" is a legal field NAME (never reaches CSS); only the value paths matter
    assert.equal(ok(mk(p)), false, JSON.stringify(mk(p)).slice(0, 120));
  }
});

test("responsive may NOT override fonts/colours/images/copy (only align, spacing, width, button variant)", () => {
  for (const bad of [{ text: { color: "#ffffff" } }, { text: { size: "xl" } }, { background: { type: "none" } }, { button: { color: "#ffffff" } }, { images: {} }, { radius: "md" }]) {
    assert.equal(ok({ responsive: { mobile: bad } }), false);
  }
  assert.equal(ok({ responsive: { desktop: { width: "wide" } } }), false);
});

test("images: prototype keys, bad field names, too many fields", () => {
  const raw = JSON.parse('{"images":{"__proto__":{"focalX":0,"focalY":0}}}');
  assert.equal(ok(raw), false);
  for (const k of ["constructor", "prototype", "Image", "a-b", "a b", "1x", "x".repeat(33), "image;x"]) assert.equal(ok({ images: { [k]: { focalX: 0, focalY: 0 } } }), false, k);
  const many: Record<string, unknown> = {};
  for (let i = 0; i < 17; i++) many[`f${i}`] = { focalX: 0, focalY: 0 };
  assert.equal(ok({ images: many }), false);
  const proto = JSON.parse('{"__proto__":{"background":{"type":"none"}}}');
  assert.equal(ok(proto), false);
  assert.equal(ok(JSON.parse('{"constructor":{"x":1}}')), false);
});

test("numbers: out of range, NaN, Infinity, huge, wrong type", () => {
  const o = (opacity: unknown) => ok({ background: { type: "image", imageUrl: IMG, overlay: { color: "#000000", opacity } } });
  assert.equal(o(0), true); assert.equal(o(0.9), true);
  for (const bad of [0.91, 1, -0.1, NaN, Infinity, 1e308, "0.5", null]) assert.equal(o(bad), false, String(bad));
  for (const bad of [1.01, -0.01, 1e9, NaN]) assert.equal(ok({ images: { image: { focalX: bad, focalY: 0 } } }), false);
});

test("2 KB cap, unknown keys, depth and size abuse", () => {
  assert.equal(ok({ unknown: 1 }), false);
  assert.equal(ok({ background: { type: "none", extra: 1 } }), false);
  assert.equal(STYLE_MAX_BYTES, 2048);
  assert.equal(ok({ background: { type: "color", color: "#" + "a".repeat(3000) } }), false);
  assert.equal(ok({ images: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`f${i}`, { focalX: 0.5, focalY: 0.5, aspect: "16:9" }])) }), false);
  const cyc: Record<string, unknown> = {}; cyc.self = cyc;
  assert.equal(ok(cyc), false);
  assert.equal(ok(JSON.parse(`{"a":${"[".repeat(500)}${"]".repeat(500)}}`)), false);
  assert.equal(ok(Object.assign(Object.create({ background: 1 }), {})), false); // exotic prototype
});

test("background image: tenant-owned only; other tenant / http / svg-ish / breakout chars refused", () => {
  const bg = (imageUrl: string) => ({ background: { type: "image", imageUrl } });
  assert.equal(ok(bg(IMG), T), true);
  assert.equal(ok(bg(OTHER), T), false);
  assert.equal(ok(bg(IMG.replace("https", "http")), T), false);
  assert.equal(ok(bg("/assets/hero.jpg"), T), false);
  assert.equal(ok(bg(IMG + '")'), T), false);
  assert.equal(ok(bg(IMG + "?x=1"), T), false);
  assert.equal(ok(bg(`https://res.cloudinary.com/demo/image/upload/agrosphere/${T}/a(1).jpg`), T), false);
  assert.equal(ok(bg(`https://evil.example/agrosphere/${T}/a.jpg`), T), false);
  assert.equal(ok({ background: { type: "image" } }), false); // image type needs a url
});

test("parseSectionInput wires style through (tenant-aware), NULL clears, {} kept", () => {
  const spec = getSectionSpec("about", "story")!;
  const base = { headline: "H", subheadline: "", bodyText: "b" };
  const r1 = parseSectionInput(spec, { ...base, style: { spacing: { top: "lg" } } }, [], T);
  assert.equal(r1.ok, true);
  const r2 = parseSectionInput(spec, { ...base, style: { width: "red;background:url(//evil)" } }, [], T);
  assert.equal(r2.ok, false);
  const r3 = parseSectionInput(spec, { ...base, style: {} }, [], T);
  assert.equal(r3.ok && r3.style && Object.keys(r3.style).length, 0);
  const r4 = parseSectionInput(spec, { ...base, style: null }, [], T);
  assert.equal(r4.ok && r4.style, null);
  assert.equal(parseSectionInput(spec, { ...base }, [], T).ok && "style" in (parseSectionInput(spec, { ...base }, [], T) as object), false);
  assert.equal(parseDeviceVisibility({ desktop: false, tablet: false, mobile: false }).ok, false);
});

test("contrast math", () => {
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff") * 100) / 100, 21);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  assert.equal(contrastRatio("#123456", "#abcdef"), contrastRatio("#abcdef", "#123456"));
  assert.ok(Math.abs(contrastRatio("#777777", "#ffffff") - 4.48) < 0.02); // known borderline grey
  assert.equal(blendHex("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(blendHex("#ff0000", "#0000ff", 1), "#ff0000");
  assert.equal(blendHex("#ff0000", "#0000ff", 0), "#0000ff");
  assert.equal(autoForeground("#ffffff"), "#000000");
  assert.equal(autoForeground("#113c14"), "#ffffff");
});

test("computeStyleWarnings", () => {
  const w = (s: unknown, c = {}) => computeStyleWarnings(s, c);
  assert.deepEqual(w({}), []);
  assert.deepEqual(w(null), []);
  assert.deepEqual(w({ text: { color: "auto" } }), []);
  // white on white: hard failure
  const a = w({ background: { type: "color", color: "#ffffff" }, text: { color: "#ffffff" } });
  assert.equal(a.length, 1); assert.equal(a[0].code, "low_contrast"); assert.equal(a[0].severity, "hard_failure"); assert.equal(a[0].ratio, 1);
  // mid grey on white: 3.x..4.5 -> advisory warning only
  const b = w({ background: { type: "color", color: "#ffffff" }, text: { color: "#808080" } });
  assert.equal(b[0].severity, "warning");
  // same colours but large text passes 3:1
  assert.deepEqual(w({ background: { type: "color", color: "#ffffff" }, text: { color: "#808080", size: "xl" } }), []);
  // good contrast
  assert.deepEqual(w({ background: { type: "color", color: "#113c14" }, text: { color: "#ffffff" } }), []);
  // no background: checked against page background (default white)
  assert.equal(w({ text: { color: "#fefefe" } })[0].severity, "hard_failure");
  assert.deepEqual(w({ text: { color: "#fefefe" } }, { pageBackground: "#000000" }), []);
  // image: unknown avg colour -> advisory; light photo + white text fails; overlay fixes it
  const img = { type: "image", imageUrl: IMG };
  assert.equal(w({ background: img, text: { color: "#ffffff" } })[0].code, "contrast_unknown");
  assert.equal(w({ background: img, text: { color: "#ffffff" } }, { avgColor: "#dddddd" })[0].code, "low_contrast");
  assert.deepEqual(w({ background: { ...img, overlay: { color: "#000000", opacity: 0.7 } }, text: { color: "#ffffff" } }, { avgColor: "#dddddd" }), []);
  // token colours cannot be resolved: no guess
  assert.deepEqual(w({ background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } }), []);
  // button vs background
  assert.equal(w({ background: { type: "color", color: "#ffffff" }, button: { color: "#fafafa" } })[0].code, "button_low_contrast");
  // invalid style -> no warnings (never throws)
  assert.deepEqual(w({ nope: 1 }), []);
});

test("empty / invalid style renders NO wrapper (byte-identical HTML)", () => {
  const html = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(EditableBlock, p as never, createElement("section", null, "x")));
  const bare = renderToStaticMarkup(createElement("section", null, "x"));
  for (const style of [undefined, null, {}, { background: { type: "none" } }, { background: { type: "color" } }, { text: {} }, { bogus: 1 }, "str", []]) assert.equal(html({ style }), bare, JSON.stringify(style));
  assert.equal(html({ deviceVisibility: null }), bare);
  assert.equal(html({ deviceVisibility: { desktop: true, tablet: true, mobile: true } }), bare);
  assert.equal(html({ deviceVisibility: { desktop: false, tablet: false, mobile: false } }), bare); // invalid -> renders normally
  assert.equal(html({ deviceVisibility: "x" }), bare);
  assert.equal(blockStyleProps({}), null);
});

test("each token -> the expected literal class / variable", () => {
  const p = (s: unknown, o = {}) => blockStyleProps(s, o)!;
  assert.deepEqual(p({ spacing: { top: "lg", bottom: "sm" } }).className.split(" "), ["pt-16", "pb-6"]);
  assert.equal(p({ text: { align: "center" } }).className, "text-center");
  assert.equal(p({ width: "narrow" }).className, "mx-auto max-w-3xl");
  assert.equal(p({ width: "default" }), null);
  assert.equal(p({ radius: "lg" }).className, "overflow-hidden rounded-3xl");
  const c = p({ background: { type: "color", color: "#AbCdEf" }, text: { color: "auto" } });
  assert.equal(c.vars["--blk-bg"], "#abcdef"); assert.equal(c.vars["--blk-fg"], "#000000");
  assert.ok(c.className.includes("bg-[var(--blk-bg)]") && c.className.includes("text-[color:var(--blk-fg)]"));
  assert.equal(p({ background: { type: "color", color: { token: "surface" } } }).vars["--blk-bg"], "var(--card)");
  const i = p({ background: { type: "image", imageUrl: IMG, overlay: { color: "#000000", opacity: 0.5 }, position: { x: 0.25, y: 0.75 }, fixed: true } }, { tenantId: T });
  assert.equal(i.vars["--blk-bg-img"], `linear-gradient(rgba(0,0,0,0.50),rgba(0,0,0,0.50)),url("${IMG}")`);
  assert.equal(i.vars["--blk-bg-size"], "100% 100%,cover"); assert.equal(i.vars["--blk-bg-pos"], "0% 0%,25% 75%");
  assert.ok(i.className.includes("bg-fixed"));
  assert.equal(blockStyleProps({ background: { type: "image", imageUrl: OTHER } }, { tenantId: T }), null); // render-time tenant re-check
  assert.equal(p({ button: { variant: "outline" } }).attrs["data-blk-button"], "outline");
  // responsive
  assert.equal(p({ responsive: { mobile: { text: { align: "center" }, spacing: { top: "none" } }, tablet: { width: "full" } } }).className, "max-md:text-center max-md:pt-0 md:max-lg:max-w-none".split(" ").sort((a, b) => 0).join(" ").replace("max-md:text-center max-md:pt-0 md:max-lg:max-w-none", "md:max-lg:max-w-none max-md:text-center max-md:pt-0"));
});

test("device visibility -> responsive display classes", () => {
  assert.equal(deviceVisibilityClass({ desktop: true, tablet: true, mobile: false }), "max-md:hidden");
  assert.equal(deviceVisibilityClass({ desktop: true, tablet: false, mobile: true }), "md:max-lg:hidden");
  assert.equal(deviceVisibilityClass({ desktop: false, tablet: true, mobile: true }), "lg:hidden");
  assert.equal(deviceVisibilityClass({ desktop: false, tablet: false, mobile: true }), "lg:hidden md:max-lg:hidden");
  assert.equal(deviceVisibilityClass(null), "");
  assert.equal(deviceVisibilityClass({ desktop: "yes" }), "");
  const h = renderToStaticMarkup(createElement(EditableBlock, { deviceVisibility: { desktop: true, tablet: true, mobile: false } } as never, createElement("section", null, "TXT")));
  assert.equal(h, '<div class="max-md:hidden"><section>TXT</section></div>');
  assert.equal(h.split("TXT").length - 1, 1); // present exactly once in the HTML
});

test("rendered output: only validated values reach the style attribute; never a <style> element; no injection survives", () => {
  const evil = { background: { type: "color", color: "red;background:url(//evil)" }, text: { color: "</style><script>x</script>" }, width: "javascript:alert(1)" };
  const h = renderToStaticMarkup(createElement(EditableBlock, { style: evil } as never, createElement("p", null, "t")));
  assert.equal(h, "<p>t</p>");
  const good = renderToStaticMarkup(createElement(EditableBlock, { style: { background: { type: "color", color: "#aabbcc" }, spacing: { top: "md" } } } as never, createElement("p", null, "t")));
  assert.equal(good, '<div class="pt-10 bg-[var(--blk-bg)]" style="--blk-bg:#aabbcc"><p>t</p></div>'.replace('class="pt-10 bg-[var(--blk-bg)]"', 'class="bg-[var(--blk-bg)] pt-10"'));
  assert.ok(!/<style/i.test(good));
});

test("static: block-style never builds inline style strings or <style> from data; every class literal is in the source", () => {
  const src = readFileSync(new URL("../../lib/storefront/block-style.ts", import.meta.url), "utf8");
  const eb = readFileSync(new URL("../../components/storefront/edit/EditableBlock.tsx", import.meta.url), "utf8");
  for (const s of [src, eb]) {
    assert.ok(!/dangerouslySetInnerHTML/.test(s));
    assert.ok(!/<style[\s>]/.test(s.replace(/^\s*\/\/.*$/gm, "")), "no <style> element");
    assert.ok(!/style\s*=\s*["'`]/.test(s), "no string-valued style attribute");
  }
  for (const l of src.split(/\r?\n/)) if (/cls\.push\(|className|HIDE_ON|out\.push/.test(l) && !l.trim().startsWith("//")) assert.ok(!/`[^`]*\$\{/.test(l), `template-string class: ${l}`);
  // exhaustive: every class token produced by any enum combination is a literal in the source
  const toks = new Set<string>();
  const gen = (s: unknown) => { const r = blockStyleProps(s); if (r) r.className.split(" ").forEach((t) => toks.add(t)); };
  for (const t of SPACING_TOKENS) for (const dev of ["tablet", "mobile"]) gen({ spacing: { top: t, bottom: t }, responsive: { [dev]: { spacing: { top: t, bottom: t } } } });
  for (const a of ALIGN_TOKENS) for (const dev of ["tablet", "mobile"]) gen({ text: { align: a }, responsive: { [dev]: { text: { align: a } } } });
  for (const wd of WIDTH_TOKENS) for (const dev of ["tablet", "mobile"]) gen({ width: wd, responsive: { [dev]: { width: wd } } });
  for (const s of ["sm", "md", "lg", "xl"]) gen({ text: { size: s } });
  for (const r of ["md", "lg"]) gen({ radius: r });
  gen({ background: { type: "color", color: "#ffffff" }, text: { color: "#000000" } });
  gen({ background: { type: "image", imageUrl: IMG, fixed: true } });
  for (const d of [{ desktop: false, tablet: true, mobile: true }, { desktop: true, tablet: false, mobile: true }, { desktop: true, tablet: true, mobile: false }]) deviceVisibilityClass(d).split(" ").forEach((t) => toks.add(t));
  assert.ok(toks.size > 40);
  for (const t of toks) if (t) assert.ok(src.includes(`"${t}"`) || src.includes(`"${t} `) || src.includes(` ${t}"`) || src.includes(` ${t} `), `class "${t}" is not a literal in block-style.ts`);
});
