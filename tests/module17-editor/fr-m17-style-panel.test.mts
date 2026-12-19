// Module 17.7 / 17.8 editor style + responsive: typed commands (undo is the identity), refusals, override helpers, token/auto contrast resolution,
// block-style output for the new attributes, and the CSS consumers in app/globals.css.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyCommand, applyPatches, emptyDoc, type EditorDoc } from "../../lib/editor/commands.ts";
import { hasDeviceOverride, responsivePath, setStyle, warningChips, MOBILE_ORDER_SECTIONS, resetDevice } from "../../lib/editor/style-panel.ts";
import { computeResolvedStyleWarnings, resolveStyleColors, DEFAULT_THEME_COLORS } from "../../lib/cms/style-resolve.ts";
import { blockStyleProps } from "../../lib/storefront/block-style.ts";
import { STRINGS } from "../../lib/editor/strings.ts";

const base = (): EditorDoc => ({ ...emptyDoc(), order: ["hero", "why-choose"], fields: {} });
const run = (doc: EditorDoc, cmd: Parameters<typeof applyCommand>[1]) => { const a = applyCommand(doc, cmd); assert.ok(a, "command applied"); return a!; };

test("set-style applies, and undo (inverse patches) restores the exact document", () => {
  const d0 = base();
  const a = run(d0, setStyle("hero", ["text", "align"], "center"));
  assert.deepEqual(a.doc.style?.hero, { text: { align: "center" } });
  const b = run(a.doc, setStyle("hero", ["spacing", "top"], "lg"));
  assert.deepEqual(applyPatches(b.doc, b.inverse), a.doc);
  assert.deepEqual(applyPatches(a.doc, a.inverse), d0);
  assert.equal(applyPatches(a.doc, a.inverse).style, undefined === applyPatches(a.doc, a.inverse).style ? undefined : {});
});

test("clearing the last value drops the group and the section style; no-op returns null", () => {
  const a = run(base(), setStyle("hero", ["text", "align"], "center"));
  const c = run(a.doc, setStyle("hero", ["text", "align"], undefined));
  assert.equal(c.doc.style?.hero, undefined);
  assert.equal(applyCommand(base(), setStyle("hero", ["text", "align"], undefined)), null);
  assert.equal(applyCommand(a.doc, setStyle("hero", ["text", "align"], "center")), null);
});

test("set-style refuses invalid values, unknown keys, prototype keys, css, and unknown sections", () => {
  const d = base();
  for (const cmd of [
    setStyle("hero", ["text", "align"], "justify"),
    setStyle("hero", ["text", "color"], "red"),
    setStyle("hero", ["text", "color"], "url(javascript:alert(1))"),
    setStyle("hero", ["background"], { type: "image" }), // image without url
    setStyle("hero", ["nope"], 1),
    setStyle("hero", ["__proto__", "x"], 1),
    setStyle("hero", ["responsive", "mobile", "text", "color"], "#ffffff"), // colour is not responsive
    setStyle("hero", ["responsive", "desktop", "width"], "full"),
    setStyle("ghost", ["width"], "full"),
  ]) assert.equal(applyCommand(d, cmd), null);
});

test("responsive overrides: only the schema's keys, flags and reset", () => {
  let doc = base();
  doc = run(doc, setStyle("hero", responsivePath("mobile", "text.align"), "center")).doc;
  doc = run(doc, setStyle("hero", responsivePath("mobile", "spacing.top"), "sm")).doc;
  assert.equal(hasDeviceOverride(doc.style?.hero, "mobile"), true);
  assert.equal(hasDeviceOverride(doc.style?.hero, "tablet"), false);
  const r = run(doc, resetDevice("hero", "mobile"));
  assert.equal(r.doc.style?.hero, undefined);
  assert.deepEqual(applyPatches(r.doc, r.inverse), doc);
});

test("device visibility: hide one, hide two, refuse the last (needs the hide-block confirm), restore removes the entry", () => {
  let doc = base();
  doc = run(doc, { type: "set-device-visibility", key: "hero", device: "mobile", visible: false }).doc;
  doc = run(doc, { type: "set-device-visibility", key: "hero", device: "tablet", visible: false }).doc;
  assert.equal(applyCommand(doc, { type: "set-device-visibility", key: "hero", device: "desktop", visible: false }), null);
  const back = run(doc, { type: "set-device-visibility", key: "hero", device: "mobile", visible: true });
  assert.deepEqual(back.doc.deviceVisibility?.hero, { desktop: true, tablet: false, mobile: true });
  const u1 = run(base(), { type: "set-device-visibility", key: "hero", device: "mobile", visible: false });
  assert.deepEqual(applyPatches(u1.doc, u1.inverse), base());
});

test("mobileOrder is a command for the two-column blocks and is validated", () => {
  assert.deepEqual([...MOBILE_ORDER_SECTIONS], ["hero", "why-choose"]);
  assert.ok(applyCommand(base(), setStyle("why-choose", ["mobileOrder"], "text-first")));
  assert.equal(applyCommand(base(), setStyle("why-choose", ["mobileOrder"], "center")), null);
});

test("contrast: token colours resolve against the tenant theme and auto resolves via autoForeground", () => {
  const theme = { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227" };
  // primary background with the accent token as text: gold on dark green passes; muted (near white) on dark green passes; primary text on primary fails hard
  const bad = { background: { type: "color", color: { token: "primary" } }, text: { color: { token: "primary" } } };
  const w = computeResolvedStyleWarnings(bad, theme);
  assert.equal(w[0]?.code, "low_contrast");
  assert.equal(w[0]?.severity, "hard_failure");
  assert.equal(computeResolvedStyleWarnings({ background: { type: "color", color: { token: "primary" } }, text: { color: { token: "muted" } } }, theme).length, 0);
  const auto = resolveStyleColors({ background: { type: "color", color: "#ffffff" }, text: { color: "auto" } }, theme) as { text: { color: string } };
  assert.equal(auto.text.color, "#000000");
  assert.equal(computeResolvedStyleWarnings({ background: { type: "color", color: "#000000" }, text: { color: "auto" } }, theme).length, 0);
  // a different tenant theme changes the verdict for the same token style
  const light = { ...theme, primaryColor: "#f0f0f0" };
  assert.equal(computeResolvedStyleWarnings({ background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } }, light)[0]?.code, "low_contrast");
});

test("warning chips map to editor string ids with a one-click fix", () => {
  const chips = warningChips({ background: { type: "color", color: "#ffffff" }, text: { color: "#fefefe" } }, DEFAULT_THEME_COLORS);
  assert.equal(chips[0]?.id, "style.warn.hard");
  assert.equal(chips[0]?.fix, "auto");
  for (const c of chips) assert.ok(c.id in STRINGS);
  assert.deepEqual(warningChips({}), []);
});

test("block-style: empty stays null; new attributes only when set; vars are validated values", () => {
  assert.equal(blockStyleProps({}), null);
  const p = blockStyleProps({ mobileOrder: "image-first", button: { variant: "outline", color: "#336699" }, images: { imageUrl: { focalX: 0.25, focalY: 0.75, aspect: "1:1" } } })!;
  assert.equal(p.attrs["data-blk-order"], "image-first");
  assert.equal(p.attrs["data-blk-focal"], "1");
  assert.equal(p.attrs["data-blk-aspect"], "1:1");
  assert.equal(p.vars["--focal-x"], "25%");
  assert.equal(p.vars["--focal-y"], "75%");
  assert.match(p.vars["--blk-btn-fg"], /^#(ffffff|000000)$/);
  assert.equal(blockStyleProps({ images: { other: { focalX: 0.1, focalY: 0.1 } } }), null);
});

test("globals.css has a consumer rule for every attribute block-style emits", () => {
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
  for (const needle of ['[data-blk-button="solid"]', '[data-blk-button-tablet="outline"]', '[data-blk-button-mobile="ghost"]', "[data-blk-focal]", '[data-blk-aspect="16:9"]', '[data-blk-order="image-first"]', '[data-blk-order="text-first"]', "--blk-btn-fg"]) assert.ok(css.includes(needle), needle);
});
