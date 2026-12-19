// Module 17 round 3 (unit): decorative images, the localStorage restore decision, token/auto contrast against a NON-default theme, per-field style errors,
// the asset reference payload shape, and the saved-baseline dirty flag (S-01).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStyle, parseStyleDetailed, isImageDecorative, computeStyleWarnings, contrastRatio } from "../../lib/cms/style-schema.ts";
import { parseSectionInput } from "../../lib/cms/shared.ts";
import { getSectionSpec } from "../../lib/cms/blocks/registry.ts";
import { resolveStyleColors, computeResolvedStyleWarnings, tokenHex, DEFAULT_THEME_COLORS, type ThemeColors } from "../../lib/cms/style-resolve.ts";
import { computeTenantStyleWarnings } from "../../lib/storefront/style-warnings-server.ts";
import { blockStyleProps, imageCropVars } from "../../lib/storefront/block-style.ts";
import { rowToDocPart, docToSaveValues } from "../../lib/editor/doc-map.ts";
import { SECTION_INVENTORY } from "../../lib/cms/shared.ts";
import { applyCommand, type EditorDoc } from "../../lib/editor/commands.ts";
import { sectionsMissingAlt } from "../../lib/editor/image-tools.ts";
import { baselineForRestore, parseMirror, serializeMirror, shouldOfferRestore } from "../../lib/editor/mirror.ts";
import { makeBaseline } from "../../lib/editor/page-save.ts";
import { errorForPath, hasUnattributedError, styleFieldErrors } from "../../lib/editor/style-panel.ts";
import { useEditorStore, docSig } from "../../stores/editorStore.ts";

const T = "tenant123";
const IMG = `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/${T}/cms/a.jpg`;
const HERO = SECTION_INVENTORY.home.find((s) => s.key === "hero")!;
const ICONS = ["Leaf"];

// ---------- decorative ----------
test("decorative: strict boolean, bare {decorative} or with a crop; golden-neutral for styles without it", () => {
  assert.equal(parseStyle({ images: { image: { decorative: true } } }).ok, true);
  assert.equal(parseStyle({ images: { image: { focalX: 0.2, focalY: 0.3, decorative: true } } }).ok, true);
  for (const bad of ["true", 1, null, "yes"]) assert.equal(parseStyle({ images: { image: { decorative: bad } } }).ok, false, String(bad));
  assert.equal(parseStyle({ images: { image: {} } }).ok, false);
  assert.equal(parseStyle({ images: { image: { focalX: 0.2, decorative: true } } }).ok, false, "half a focal point");
  assert.equal(parseStyle({ images: { image: { aspect: "16:9", decorative: true } } }).ok, false, "aspect without focal");
  assert.equal(parseStyle({ images: { image: { focalX: 0.2, focalY: 0.3 } } }).ok, true, "old shape still valid");
  assert.equal(isImageDecorative({ images: { image: { decorative: true } } }), true);
  assert.equal(isImageDecorative({ images: { image: { decorative: false } } }), false);
  assert.equal(isImageDecorative({ images: { image: { focalX: 0, focalY: 0 } } }), false);
  assert.equal(isImageDecorative(null), false);
  // rendering: a bare decorative entry adds no crop attributes/vars; a plain style is unchanged
  assert.equal(blockStyleProps({ images: { image: { decorative: true } } }), null);
  assert.equal(imageCropVars({ images: { image: { decorative: true } } }, "image"), null);
  assert.ok(blockStyleProps({ images: { image: { focalX: 0.2, focalY: 0.3 } } }));
});

test("decorative round trip: row -> document -> save values -> parseSectionInput", () => {
  const row = { headline: "H", subheadline: "S", body: null, imageUrl: IMG, imageAlt: null, style: { images: { image: { decorative: true } }, text: { align: "center" } } };
  const part = rowToDocPart(HERO, row);
  assert.equal(part.fields.imageDecorative, "1");
  assert.deepEqual(part.style, { text: { align: "center" } }, "decorative is lifted out of the document style");
  const doc: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: part.fields }, style: { hero: part.style! } };
  assert.deepEqual(sectionsMissingAlt(doc), [], "decorative is not 'missing alt'");
  const vals = docToSaveValues(HERO, doc, "hero");
  assert.equal(vals.imageAlt, "");
  assert.deepEqual((vals.style as any).images.image, { decorative: true });
  const p = parseSectionInput(HERO, vals, ICONS, T);
  assert.ok(p.ok, JSON.stringify(p));
  if (p.ok) {
    assert.equal(p.imageAlt, null);
    assert.equal(isImageDecorative(p.style), true);
  }
  // un-marking removes it from the saved style
  const off = applyCommand(doc, { type: "set-alt", key: "hero", field: "image", alt: "A field", decorative: false })!;
  assert.equal(isImageDecorative(docToSaveValues(HERO, off.doc, "hero").style), false);
  // a crop kept next to decorative survives
  const row2 = { ...row, style: { images: { image: { focalX: 0.1, focalY: 0.9, decorative: true } } } };
  const d2 = rowToDocPart(HERO, row2);
  assert.deepEqual(d2.style, { images: { image: { focalX: 0.1, focalY: 0.9 } } });
  const doc2: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: d2.fields }, style: { hero: d2.style! } };
  assert.deepEqual((docToSaveValues(HERO, doc2, "hero").style as any).images.image, { focalX: 0.1, focalY: 0.9, decorative: true });
  // a row without it is untouched
  const plain = rowToDocPart(HERO, { headline: "H", subheadline: "", body: null, imageUrl: IMG, imageAlt: "A farm", style: { text: { align: "left" } } });
  assert.equal(plain.fields.imageDecorative, undefined);
  assert.deepEqual(plain.style, { text: { align: "left" } });
});

// ---------- contrast against a NON-default theme ----------
const LIGHT: ThemeColors = { primaryColor: "#ffeb3b", secondaryColor: "#212121", accentColor: "#fafafa" }; // yellow primary, near-black secondary, near-white accent
test("token colours resolve against the tenant theme, not the platform default", () => {
  assert.equal(tokenHex("primary", LIGHT), "#ffeb3b");
  assert.equal(tokenHex("primary", DEFAULT_THEME_COLORS), "#1B5E20");
  assert.equal(tokenHex("surface", LIGHT), "#ffffff");
  const r = resolveStyleColors({ background: { type: "color", color: { token: "primary" } }, text: { color: "auto" } }, LIGHT) as any;
  assert.equal(r.background.color, "#ffeb3b");
  assert.equal(r.text.color, "#000000", "auto picks black on a yellow brand colour");
  const r2 = resolveStyleColors({ background: { type: "color", color: { token: "primary" } }, text: { color: "auto" } }, DEFAULT_THEME_COLORS) as any;
  assert.equal(r2.text.color, "#ffffff", "auto picks white on the default green");
});
test("the same style passes on the default theme and fails on a light brand colour", () => {
  const style = { background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } };
  assert.deepEqual(computeResolvedStyleWarnings(style, DEFAULT_THEME_COLORS), []);
  const w = computeResolvedStyleWarnings(style, LIGHT);
  assert.equal(w.length, 1);
  assert.equal(w[0].code, "low_contrast");
  assert.equal(w[0].severity, "hard_failure", "white on yellow is below 3:1");
  assert.ok(contrastRatio("#ffffff", "#ffeb3b") < 3);
  // token TEXT colour on a token background
  const tt = computeResolvedStyleWarnings({ background: { type: "color", color: { token: "secondary" } }, text: { color: { token: "secondary" } } }, LIGHT);
  assert.equal(tt[0]?.code, "low_contrast", "same colour on itself");
  // auto never warns (it is chosen for contrast) on any theme
  for (const th of [LIGHT, DEFAULT_THEME_COLORS]) assert.deepEqual(computeResolvedStyleWarnings({ background: { type: "color", color: { token: "accent" } }, text: { color: "auto" } }, th), []);
  // button colour vs a token background (3:1)
  const bw = computeResolvedStyleWarnings({ background: { type: "color", color: { token: "accent" } }, button: { color: { token: "primary" } } }, LIGHT);
  assert.equal(bw[0]?.code, "button_low_contrast");
  // the pure (theme-less) check still skips tokens: no guess
  assert.deepEqual(computeStyleWarnings({ background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } }), []);
});
test("computeTenantStyleWarnings uses the injected tenant theme", async () => {
  const style = { background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } };
  const calls: string[] = [];
  const light = await computeTenantStyleWarnings("t-light", style, {}, { getTheme: async (id) => { calls.push(id); return LIGHT; } });
  const dflt = await computeTenantStyleWarnings("t-default", style, {}, { getTheme: async () => DEFAULT_THEME_COLORS });
  assert.deepEqual(calls, ["t-light"]);
  assert.equal(light[0]?.code, "low_contrast");
  assert.deepEqual(dflt, []);
});

// ---------- per-field style errors ----------
test("parseSectionInput reports the refused style value paths; the panel maps them to controls", () => {
  const p = parseSectionInput(HERO, { headline: "H", style: { background: { type: "image", imageUrl: "https://res.cloudinary.com/demo/image/upload/agrosphere/othertenant/cms/x.jpg" }, text: { align: "sideways" } } }, ICONS, T);
  assert.equal(p.ok, false);
  if (p.ok) return;
  assert.equal(p.errors.style, "Style is invalid.");
  assert.ok(p.errors["style.text.align"], JSON.stringify(p.errors));
  const own = parseStyleDetailed({ background: { type: "image", imageUrl: "https://res.cloudinary.com/demo/image/upload/agrosphere/othertenant/cms/x.jpg" } }, { tenantId: T });
  assert.deepEqual(own, { ok: false, paths: ["background.imageUrl"] });
  const bad = parseStyleDetailed({ evil: 1, "x y": 2 });
  assert.equal(bad.ok, false);
  assert.ok(!(bad as any).paths.some((x: string) => x.includes(" ")), "free-form keys never become paths");
  const errs = { "sections.hero.style.background.imageUrl": "no", "sections.hero.style.text.align": "no", "sections.about.style.width": "no", "sections.hero.headline": "x" };
  const fe = styleFieldErrors(errs, "hero");
  assert.deepEqual(Object.keys(fe).sort(), ["background.imageUrl", "text.align"]);
  assert.ok(errorForPath(fe, ["background", "imageUrl"]));
  assert.ok(errorForPath(fe, ["background"]), "a container control owns errors inside it");
  assert.equal(errorForPath(fe, ["width"]), undefined);
  assert.equal(hasUnattributedError(fe, [["background", "imageUrl"], ["text", "align"]]), false);
  assert.equal(hasUnattributedError(fe, [["text", "align"]]), true);
});

// ---------- mirror / restore ----------
const baseDoc: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: { headline: "A", subheadline: "" } } };
test("mirror: stores counters, never a token; restore only when newer and different", () => {
  const base = makeBaseline("home", baseDoc, { hero: 3 }, { slots: {}, hidden: [], removed: [], extraKeys: [], version: "none" });
  const text = serializeMirror({ ...baseDoc, fields: { hero: { headline: "B", subheadline: "" } } }, base, 5000)!;
  assert.ok(!/token|csrf|session|cookie/i.test(text));
  const m = parseMirror(text)!;
  assert.deepEqual(m.base, { versions: { hero: 3 }, layoutVersion: "none" });
  assert.equal(shouldOfferRestore(m, { doc: baseDoc, serverUpdatedAt: 4000 }), true);
  assert.equal(shouldOfferRestore(m, { doc: baseDoc, serverUpdatedAt: 6000 }), false, "server copy is newer");
  assert.equal(shouldOfferRestore(m, { doc: m.doc, serverUpdatedAt: 0 }), false, "identical");
  assert.equal(shouldOfferRestore(null, { doc: baseDoc, serverUpdatedAt: 0 }), false);
  for (const bad of [null, "", "{", "[]", JSON.stringify({ at: 1, doc: {} }), JSON.stringify({ at: "x", doc: baseDoc, base: {} }), JSON.stringify({ at: 1, doc: baseDoc })]) assert.equal(parseMirror(bad), null, String(bad));
  assert.equal(serializeMirror({ ...baseDoc, fields: { hero: { headline: "x".repeat(250_000) } } }, base, 1), null, "too large is not kept");
  // restore re-submits with the ORIGINAL version tokens (server moved on to 4): the baseline keeps the mirror's 3 so the save is a 409
  const serverBase = makeBaseline("home", baseDoc, { hero: 4 }, { slots: {}, hidden: [], removed: [], extraKeys: [], version: "2026-01-02" });
  const restored = baselineForRestore(serverBase, m);
  assert.equal(restored.versions.hero, 3);
  assert.equal(restored.layout.version, "none");
  assert.deepEqual(restored.snapshots, serverBase.snapshots, "saved snapshots stay the server's, so the restored edit is dirty");
});

// ---------- S-01 saved baseline ----------
const seed = () => useEditorStore.getState().init({ bootKey: "k", pageKey: "home", device: "desktop", selection: null, doc: { order: ["hero"], hidden: [], fields: { hero: { headline: "A", subheadline: "" } } }, readOnly: false });
const st = () => useEditorStore.getState();
const edit = (v: string) => st().dispatch({ type: "set-field", key: "hero", field: "headline", value: v, coalesceKey: `c${v}` });
test("dirty follows the saved baseline (S-01)", () => {
  seed();
  assert.equal(st().dirty, false);
  edit("B");
  assert.equal(st().dirty, true);
  st().markSaved(st().doc);
  assert.equal(st().dirty, false);
  st().undo(); // do, save, undo -> dirty (the server holds B)
  assert.equal(st().dirty, true);
  st().redo(); // back to the saved state -> clean
  assert.equal(st().dirty, false);
  edit("C"); // save, edit, undo to saved -> clean
  assert.equal(st().dirty, true);
  st().undo();
  assert.equal(st().dirty, false);
  assert.equal(st().doc.fields.hero.headline, "B");
  // multiple saves
  edit("D");
  st().markSaved(st().doc);
  edit("E");
  st().markSaved(st().doc);
  st().undo();
  assert.equal(st().dirty, true, "past the second save");
  st().undo();
  assert.equal(st().dirty, true);
  st().redo();
  assert.equal(st().doc.fields.hero.headline, "D");
  assert.equal(st().dirty, true);
  st().redo();
  assert.equal(st().dirty, false, "redo back to the last saved doc");
  // an edit made while a flush was in flight keeps dirty after markSaved(sentDoc)
  const sent = st().doc;
  edit("F");
  st().markSaved(sent);
  assert.equal(st().dirty, true);
  assert.equal(docSig(st().doc) !== st().savedSig, true);
  // restore replaces the doc against the server baseline: dirty, history restarts
  seed();
  st().replaceDoc({ order: ["hero"], hidden: [], fields: { hero: { headline: "Z", subheadline: "" } } });
  assert.equal(st().dirty, true);
  assert.equal(st().past.length, 0);
});

// ---------- asset reference payload ----------
test("a Library pick sends {assetId} and clears when the image changes", () => {
  const doc: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: { headline: "A", subheadline: "" } } };
  const a = applyCommand(doc, { type: "replace-image", key: "hero", field: "image", url: IMG, assetId: "ck123abc" })!;
  const v = docToSaveValues(HERO, a.doc, "hero");
  assert.deepEqual(v.imageAsset, { assetId: "ck123abc" });
  assert.equal(v.imageUrl, IMG);
  const b = applyCommand(a.doc, { type: "replace-image", key: "hero", field: "image", url: IMG.replace("a.jpg", "b.jpg") })!;
  assert.equal(docToSaveValues(HERO, b.doc, "hero").imageAsset, undefined, "an upload after a pick drops the reference");
  assert.equal(applyCommand(doc, { type: "replace-image", key: "hero", field: "image", url: IMG, assetId: "bad id!" }), null);
  const rm = applyCommand(a.doc, { type: "remove-image", key: "hero", field: "image" })!;
  assert.equal(docToSaveValues(HERO, rm.doc, "hero").imageAsset, undefined);
  const undo = a.inverse.length === 2; // both paths are reversible
  assert.ok(undo);
});
