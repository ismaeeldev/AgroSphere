// Module 17.4 gap fixes (B2): Markdown toolbar edits, searchable picker logic, hidden-page warning, list-item rects + error rects in the protocol, history
// coalescing (700 ms), highlight pairing, floating-toolbar mode, hostile input. Pure: no browser, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { insertLink, safeMarkdownHref, toggleFormat } from "../../lib/cms/editor-inline-markdown.ts";
import { PICKER_LIMIT, isPageHidden, navigate, pickerUrl, toDisabledPages, toPickerItems } from "../../lib/cms/editor-picker-logic.ts";
import { envelope, parseBridgeMessage, parseEditorMessage, MAX_RECTS_BYTES } from "../../lib/cms/editor-protocol.ts";
import { fitRectsPayload } from "../../lib/cms/editor-bridge-logic.ts";
import { COALESCE_WINDOW_MS, applyCommand, applyPatches, pushHistory, type EditorDoc, type HistoryEntry } from "../../lib/editor/commands.ts";
import { contentFieldsFor, fieldProblemsFromSaveErrors, headlineWithHighlight, isMarkdownField, textToolbarMode } from "../../lib/editor/inline-fields.ts";
import { fieldLabel } from "../../lib/editor/selection-labels.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { SafeMarkdown } from "../../components/storefront/about/SafeMarkdown.tsx";

// ---- Markdown toolbar --------------------------------------------------------------------------------------------------------------------
test("markdown: bold / italic wrap the selection, a second click unwraps, an empty selection inserts a selected placeholder", () => {
  const v = "Grow healthy crops";
  const b = toggleFormat(v, 5, 12, "bold", 500)!;
  assert.equal(b.value, "Grow **healthy** crops");
  assert.deepEqual([b.start, b.end], [7, 14], "the inner text stays selected");
  const un = toggleFormat(b.value, b.start, b.end, "bold", 500)!;
  assert.equal(un.value, v, "second click removes the markers");
  assert.equal(toggleFormat(v, 5, 12, "italic", 500)!.value, "Grow *healthy* crops");
  const ph = toggleFormat("ab", 1, 1, "bold", 500)!;
  assert.equal(ph.value, "a**bold text**b");
  assert.equal(ph.value.slice(ph.start, ph.end), "bold text");
  assert.equal(toggleFormat(v, 12, 5, "bold", 500)!.value, "Grow **healthy** crops", "reversed selection works");
});

test("markdown: refused (null) for multi-line or star-containing selections and when the result would pass the limit", () => {
  assert.equal(toggleFormat("a\nb", 0, 3, "bold", 500), null);
  assert.equal(toggleFormat("a*b", 0, 3, "italic", 500), null);
  assert.equal(toggleFormat("abc", 0, 3, "bold", 6), null, "7 characters after wrapping > 6");
  assert.ok(toggleFormat("abc", 0, 3, "bold", 7));
  assert.equal(toggleFormat("\u{1F600}\u{1F600}", 0, 4, "bold", 6)?.value, "**\u{1F600}\u{1F600}**", "limit is counted in code points (2 emoji + 4 stars = 6)");
});

test("markdown: link inserts [label](href) with the selection as the label, only for the storefront's allow-list", () => {
  assert.equal(insertLink("Visit our shop today", 10, 14, "https://example.com/a", 500)!.value, "Visit our [shop](https://example.com/a) today");
  assert.equal(insertLink("x", 0, 0, "mailto:hi@example.com", 500)!.value, "[link](mailto:hi@example.com)x");
  assert.equal(insertLink("abc", 99, 99, "https://example.com", 500)!.value, "abc[link](https://example.com)", "offsets are clamped");
  assert.equal(insertLink("a [b] c", 2, 5, "https://example.com", 500)!.value, "a [b](https://example.com) c", "brackets in the label are neutralised");
  for (const bad of ["javascript:alert(1)", "data:text/html,<b>", "vbscript:x", "/relative", "https://a.com/x y", "https://a.com/x)y", "https://a.com\nx", "ftp://a.com", "", "//evil.com", "https://a.com/\u0000"]) {
    assert.equal(safeMarkdownHref(bad), null, bad);
    assert.equal(insertLink("t", 0, 1, bad, 500), null, bad);
  }
  assert.equal(insertLink("t", 0, 1, "https://example.com/" + "a".repeat(2100), 50000), null, "href longer than 2000 refused");
  assert.equal(insertLink("t".repeat(10), 0, 10, "https://example.com", 15), null, "over the limit refused");
});

test("markdown: what the toolbar writes is exactly what the storefront renderer understands (no HTML ever produced)", () => {
  const edit = toggleFormat("Hello world", 0, 5, "bold", 500)!;
  const linked = insertLink(edit.value, 10, 15, "https://example.com", 500)!;
  assert.equal(linked.value, "**Hello** [world](https://example.com)");
  assert.ok(!/[<>]/.test(linked.value));
  // the renderer builds React elements from this text; render to a string and check the structure
  const html = renderToStaticMarkup(SafeMarkdown({ text: linked.value }) as never);
  assert.match(html, /<strong>Hello<\/strong>/);
  assert.match(html, /<a href="https:\/\/example\.com\/"[^>]*>world<\/a>/);
});

test("markdown fields: the rich-text body is Markdown, headings and buttons are not", () => {
  assert.equal(isMarkdownField("about", "story", "body"), true);
  assert.equal(isMarkdownField("about", "story", "headline"), false);
  assert.equal(isMarkdownField("home", "hero", "headline"), false);
  assert.equal(isMarkdownField("home", "hero", null), false);
  const fields = contentFieldsFor("about", "story", undefined);
  assert.equal(fields.find((f) => f.name === "body")?.markdown, true);
});

// ---- searchable pickers + hidden page --------------------------------------------------------------------------------------------------
test("picker: urls are encoded and capped, answers are normalised to at most 20 safe {id, name} rows", () => {
  assert.equal(pickerUrl("product", "a b&c"), "/api/dashboard/editor/products?q=a%20b%26c");
  assert.equal(pickerUrl("category", " x "), "/api/dashboard/editor/categories?q=x");
  assert.ok(pickerUrl("product", "z".repeat(500)).length < 200);
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: `id${i}`, name: `N${i}` }));
  assert.equal(toPickerItems("product", { products: rows }).length, PICKER_LIMIT);
  assert.deepEqual(toPickerItems("category", { categories: [{ id: "c1", name: "Seeds" }, { id: "bad id!", name: "x" }, { id: 5, name: "y" }, null, { id: "c2" }] }), [{ id: "c1", name: "Seeds" }]);
  assert.deepEqual(toPickerItems("product", { categories: rows }), [], "wrong key");
  assert.deepEqual(toPickerItems("product", null), []);
  assert.deepEqual(toPickerItems("product", { products: "x" }), []);
});

test("picker: keyboard model wraps, jumps, and ignores other keys", () => {
  assert.equal(navigate(-1, "ArrowDown", 3), 0);
  assert.equal(navigate(0, "ArrowDown", 3), 1);
  assert.equal(navigate(2, "ArrowDown", 3), 0, "wraps down");
  assert.equal(navigate(0, "ArrowUp", 3), 2, "wraps up");
  assert.equal(navigate(-1, "ArrowUp", 3), 2);
  assert.equal(navigate(1, "Home", 3), 0);
  assert.equal(navigate(1, "End", 3), 2);
  assert.equal(navigate(1, "a", 3), null);
  assert.equal(navigate(-1, "ArrowDown", 0), -1, "empty list");
  assert.equal(navigate(-1, "Enter", 0), null);
});

test("hidden page warning: only a real page that the tenant turned off warns; unknown keys and an unloaded list do not", () => {
  assert.equal(isPageHidden(["about"], "about"), true);
  assert.equal(isPageHidden(["about"], "home"), false);
  assert.equal(isPageHidden(null, "about"), false, "not loaded yet: no warning");
  assert.equal(isPageHidden(["nope"], "nope"), false, "not a page");
  assert.equal(isPageHidden([], ""), false);
  assert.deepEqual(toDisabledPages({ disabled: ["about", "x y", 5, "bundles"] }), ["about", "bundles"]);
  assert.deepEqual(toDisabledPages(null), []);
});

// ---- protocol additions ------------------------------------------------------------------------------------------------------------------
const rects = (extra: Record<string, unknown> = {}) => ({ pageKey: "home", scrollY: 0, docHeight: 3000, viewport: { w: 1280, h: 800 }, blocks: [{ sectionKey: "hero", top: 0, left: 0, width: 1280, height: 600 }], locked: [], field: null, ...extra });

test("protocol: rects may carry item rects and error rects; strict, bounded, registry-checked", () => {
  const item = { sectionKey: "faq", list: "items", index: 2, top: 10, left: 20, width: 300, height: 80 };
  const errRect = { sectionKey: "hero", field: "headline", top: 1, left: 2, width: 3, height: 4 };
  assert.equal(parseBridgeMessage(envelope("rects", rects({ items: [item], errors: [errRect] }))).ok, true);
  assert.equal(parseBridgeMessage(envelope("rects", rects())).ok, true, "old payloads still valid (additive)");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ items: [{ ...item, list: "__proto__" }] }))).ok, false, "unknown list");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ items: [{ ...item, extra: 1 }] }))).ok, false, "strict");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ items: [{ ...item, index: 100 }] }))).ok, false, "index cap");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ items: Array.from({ length: 31 }, () => item) }))).ok, false, "at most 30 items");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ errors: Array.from({ length: 9 }, () => errRect) }))).ok, false, "at most 8 error rects");
  assert.equal(parseBridgeMessage(envelope("rects", rects({ errors: [{ ...errRect, field: "nope" }] }))).ok, false, "unknown field");
  // the 8 KB rects cap still applies to the whole message, extras included
  const big = Array.from({ length: 30 }, (_, i) => ({ ...item, index: i % 99, sectionKey: "faq", top: 100000 + i }));
  const r = parseBridgeMessage(envelope("rects", rects({ items: big, errors: Array.from({ length: 8 }, () => errRect), blocks: Array.from({ length: 60 }, (_, i) => ({ sectionKey: `s${i}-${"x".repeat(50)}`, top: 100000, left: 100000, width: 1000000, height: 1000000 })) })));
  assert.equal(r.ok, false);
  assert.ok(MAX_RECTS_BYTES === 8 * 1024);
});

test("bridge: fitRectsPayload trims items, then errors, BEFORE blocks and always lands under the budget", () => {
  const item = (i: number) => ({ sectionKey: "faq", list: "items", index: i, top: 1000 * i, left: 0, width: 800, height: 90 });
  const blocks = Array.from({ length: 10 }, (_, i) => ({ sectionKey: `s${i}`, top: i * 100, left: 0, width: 1280, height: 90 }));
  const p = { blocks, locked: [], items: Array.from({ length: 30 }, (_, i) => item(i)), errors: [{ sectionKey: "hero", field: "headline", top: 0, left: 0, width: 5, height: 5 }] };
  const fit = fitRectsPayload(p, 1400);
  assert.ok(JSON.stringify(fit).length <= 1400, "fits");
  assert.equal(fit.blocks.length, 10, "blocks untouched");
  assert.ok((fit.items?.length ?? 0) < 30, "items trimmed");
  assert.equal(fitRectsPayload({ blocks, locked: [] }, 100000).blocks.length, 10, "no extras: unchanged");
  const tiny = fitRectsPayload(p, 200);
  assert.ok(tiny.blocks.length < 10 && (tiny.items?.length ?? 0) === 0 && (tiny.errors?.length ?? 0) === 0);
});

test("protocol: set-error-fields and edit-markdown validate (editor to canvas)", () => {
  assert.equal(parseEditorMessage(envelope("set-error-fields", { fields: [{ sectionKey: "hero", field: "headline" }] })).ok, true);
  assert.equal(parseEditorMessage(envelope("set-error-fields", { fields: [] })).ok, true, "empty clears");
  assert.equal(parseEditorMessage(envelope("set-error-fields", { fields: Array.from({ length: 9 }, () => ({ sectionKey: "hero", field: "headline" })) })).ok, false);
  assert.equal(parseEditorMessage(envelope("set-error-fields", { fields: [{ sectionKey: "Hero", field: "headline" }] })).ok, false);
  assert.equal(parseEditorMessage(envelope("edit-markdown", { format: "bold" })).ok, true);
  assert.equal(parseEditorMessage(envelope("edit-markdown", { format: "link", href: "https://example.com" })).ok, true);
  assert.equal(parseEditorMessage(envelope("edit-markdown", { format: "html" })).ok, false);
  assert.equal(parseEditorMessage(envelope("edit-markdown", { format: "link", href: "https://a\u0000b" })).ok, false, "control characters refused");
  assert.equal(parseEditorMessage(envelope("edit-markdown", { format: "bold", extra: 1 })).ok, false);
  // the bridge itself re-validates the href with safeMarkdownHref before use (inline editor): a protocol-valid javascript: href inserts nothing
  assert.equal(insertLink("x", 0, 1, "javascript:alert(1)", 100), null);
});

// ---- headline highlight parts -----------------------------------------------------------------------------------------------------------
test("highlight: it is a labelled part of the headline; editing it rewrites the headline in ONE undo step", () => {
  const spec = contentFieldsFor("home", "hero", undefined).find((f) => f.name === "highlight")!;
  assert.match(spec.label, /Highlighted words/);
  assert.match(spec.label, /headline/i, "the label says it belongs to the headline");
  assert.equal(spec.partOf, "headline");
  assert.match(spec.hint ?? "", /headline/i);
  assert.equal(fieldLabel("home", "hero", "highlight"), "Heading: highlighted words");
  assert.equal(fieldLabel("home", "hero", "headline"), "Heading");
  assert.equal(headlineWithHighlight("Smart Crop Protection", "Crop", "Plant"), "Smart Plant Protection");
  assert.equal(headlineWithHighlight("Smart Crop Protection", "Nope", "Plant"), null, "old words not in the headline: nothing to rewrite");
  assert.equal(headlineWithHighlight("A A", "A", "B"), "B A", "first occurrence only");
  assert.equal(headlineWithHighlight("Hi", "", "x"), null);
  assert.equal(headlineWithHighlight("Hi", "Hi", "Hi"), null);
  // the document step: both fields change together and one undo reverts both
  const doc: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: { headline: "Smart Crop Protection", highlight: "Crop" } } };
  const hl = "Plant";
  const cmd = { type: "set-fields" as const, key: "hero", fields: { highlight: hl, headline: headlineWithHighlight("Smart Crop Protection", "Crop", hl)! } };
  const a = applyCommand(doc, cmd)!;
  assert.equal(a.doc.fields.hero.headline, "Smart Plant Protection");
  assert.equal(a.doc.fields.hero.highlight, "Plant");
  assert.deepEqual(applyPatches(a.doc, a.inverse).fields.hero, doc.fields.hero, "one undo restores BOTH fields");
  assert.equal(applyCommand(doc, { type: "set-fields", key: "hero", fields: { highlight: "Crop" } }), null, "no change = no step");
  assert.equal(applyCommand(doc, { type: "set-fields", key: "nope", fields: { headline: "x" } }), null);
  assert.equal(applyCommand(doc, { type: "set-fields", key: "hero", fields: { "bad field": "x" } }), null, "bad field name");
  assert.equal(applyCommand(doc, { type: "set-fields", key: "hero", fields: {} }), null);
});

// ---- history coalescing ------------------------------------------------------------------------------------------------------------------
test("history: typing commits to the SAME field within 700 ms merge into one undo step; 701 ms or another field starts a new one", () => {
  assert.equal(COALESCE_WINDOW_MS, 700);
  const mk = (at: number, v: string, inv: string, field = "headline"): HistoryEntry => ({ patches: [{ path: ["fields", "hero", field], value: v }], inverse: [{ path: ["fields", "hero", field], value: inv }], label: `field:hero.${field}`, coalesceKey: `hero.${field}`, at });
  let past = pushHistory([], mk(0, "a", ""));
  past = pushHistory(past, mk(700, "ab", "a"));
  assert.equal(past.length, 1, "exactly 700 ms merges");
  past = pushHistory(past, mk(1400, "abc", "ab"));
  assert.equal(past.length, 1, "the window slides with the last keystroke");
  assert.equal(past[0].inverse[0].value, "", "undo goes back to the value before the first keystroke");
  assert.equal(past[0].patches[0].value, "abc");
  past = pushHistory(past, mk(1400 + 701, "abcd", "abc"));
  assert.equal(past.length, 2, "701 ms later is a new step");
  past = pushHistory(past, mk(1400 + 701 + 10, "x", "", "subheadline"));
  assert.equal(past.length, 3, "another field never merges");
  // multi-field steps merge by path (a later keystroke touching fewer paths must not drop the earlier ones)
  const two = (at: number, h: string, hi: string, ih: string, ihi: string): HistoryEntry => ({ patches: [{ path: ["fields", "hero", "headline"], value: h }, { path: ["fields", "hero", "highlight"], value: hi }], inverse: [{ path: ["fields", "hero", "headline"], value: ih }, { path: ["fields", "hero", "highlight"], value: ihi }], label: "field:hero.highlight+headline", coalesceKey: "pair:hero.highlight", at });
  let p2 = pushHistory([], two(0, "A B", "B", "A C", "C"));
  p2 = pushHistory(p2, { patches: [{ path: ["fields", "hero", "highlight"], value: "BB" }], inverse: [{ path: ["fields", "hero", "highlight"], value: "B" }], label: "x", coalesceKey: "pair:hero.highlight", at: 100 });
  assert.equal(p2.length, 1);
  assert.equal(p2[0].patches.length, 2, "both paths kept");
  assert.equal(p2[0].inverse.find((x) => x.path[2] === "headline")?.value, "A C");
  assert.equal(p2[0].inverse.find((x) => x.path[2] === "highlight")?.value, "C", "ORIGINAL inverse wins");
  assert.equal(p2[0].patches.find((x) => x.path[2] === "highlight")?.value, "BB", "NEWEST patch wins");
});

// ---- toolbar mode + error mapping ---------------------------------------------------------------------------------------------------------
test("toolbar mode is computed from state alone (same painter pass, no lag): select, markdown-edit, none", () => {
  assert.equal(textToolbarMode("home", "hero", "headline", null, false), "select");
  assert.equal(textToolbarMode("home", "hero", "headline", null, true), "none", "read-only");
  assert.equal(textToolbarMode("home", "hero", null, null, false), "none", "no field");
  assert.equal(textToolbarMode("home", null, "headline", null, false), "none");
  assert.equal(textToolbarMode("home", "hero", "image", null, false), "none");
  assert.equal(textToolbarMode("about", "story", "body", { sectionKey: "story", field: "body" }, false), "markdown-edit");
  assert.equal(textToolbarMode("home", "hero", "headline", { sectionKey: "hero", field: "headline" }, false), "none", "plain fields have no toolbar while typing");
  assert.equal(textToolbarMode("about", "story", "body", { sectionKey: "story", field: "headline" }, false), "none", "editing a different field");
  assert.equal(textToolbarMode("home", "hero", "primaryCtaLabel", null, false), "select");
});

test("server field errors map to editable fields (headline / subheadline / bodyText / fields.<name> / list item fields), capped at 8", () => {
  const p = fieldProblemsFromSaveErrors({
    "sections.hero.headline": "Headline is required.",
    "sections.hero.bodyText": "Too long.",
    "sections.faq.fields.list:items:2:question": "Required.",
    "sections.hero.fields.highlight": "Must appear inside the headline.",
    "sections.hero.imageUrl": "not a text field",
    "page.layout": "ignored",
    "sections.Bad Key.headline": "ignored",
    "sections.hero.fields.__proto__": "x",
  });
  assert.deepEqual(p.map((x) => `${x.sectionKey}:${x.field}`), ["hero:headline", "hero:body", "faq:list:items:2:question", "hero:highlight"]);
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`sections.s${i}.headline`, "x"]));
  assert.equal(fieldProblemsFromSaveErrors(many).length, 8);
  assert.deepEqual(fieldProblemsFromSaveErrors({}), []);
});
