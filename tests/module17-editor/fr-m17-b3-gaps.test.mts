// Gap-fix B3: blank add-item (undo/redo), item-control placement, block defaults validate, LIST_IMAGE_FIELD_RE, canvas wiring.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyCommand, applyPatches, type EditorDoc } from "../../lib/editor/commands.ts";
import { addItemOp, readItems } from "../../lib/editor/list-items.ts";
import { placeItemControls } from "../../lib/editor/item-controls-placement.ts";
import { blockSpec, docToSaveValues } from "../../lib/editor/doc-map.ts";
import { generateBlockKey } from "../../lib/editor/block-key.ts";
import { listBlockDefinitions } from "../../lib/cms/blocks/registry.ts";
import { parseSectionInput } from "../../lib/cms/shared.ts";
import { SECTION_ICON_NAMES } from "../../components/storefront/sections/section-icons.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("add-item appends a BLANK item (not a copy), honours the cap, and undo/redo are exact", () => {
  const spec = { key: "items", max: 3, fields: [{ key: "title", label: "T", kind: "text" as const }, { key: "description", label: "D", kind: "textarea" as const }] };
  let doc: EditorDoc = { order: ["why-choose"], hidden: [], fields: { "why-choose": { headline: "H", "list:items:0:title": "Alpha", "list:items:0:description": "Beta" } } };
  const a = applyCommand(doc, { type: "layout", op: addItemOp("why-choose", spec, 1) })!;
  assert.ok(a);
  assert.equal(a.doc.fields["why-choose"]["list:items:1:title"], "");
  assert.equal(a.doc.fields["why-choose"]["list:items:1:description"], "");
  assert.equal(a.doc.fields["why-choose"]["list:items:0:title"], "Alpha");
  assert.equal(readItems(a.doc.fields["why-choose"], spec).length, 2);
  // inserted in the middle: the existing item shifts, the new one is blank
  const mid = applyCommand(a.doc, { type: "layout", op: addItemOp("why-choose", spec, 1) })!;
  assert.equal(mid.doc.fields["why-choose"]["list:items:1:title"], "");
  assert.equal(applyCommand(mid.doc, { type: "layout", op: addItemOp("why-choose", spec) }), null, "at the registry cap (3)");
  // undo = inverse patches, redo = forward patches
  assert.deepEqual(applyPatches(a.doc, a.inverse), doc);
  assert.deepEqual(applyPatches(applyPatches(a.doc, a.inverse), a.patches), a.doc);
  doc = a.doc;
});

test("item-controls placement: outside the item box, flips near the frame edge, never overlaps", () => {
  const view = { w: 800, h: 600 };
  const cl = { w: 120, h: 32 };
  const overlaps = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) => p.x < r.x + r.w && p.x + cl.w > r.x && p.y < r.y + r.h && p.y + cl.h > r.y;
  const mid = { x: 100, y: 200, w: 300, h: 120 };
  const p1 = placeItemControls(mid, cl, view);
  assert.equal(p1.side, "above");
  assert.equal(p1.x, 100 + 300 - 120);
  assert.equal(overlaps(p1, mid), false);
  const top = { x: 100, y: 10, w: 300, h: 120 };
  const p2 = placeItemControls(top, cl, view);
  assert.equal(p2.side, "below");
  assert.equal(overlaps(p2, top), false);
  const tall = { x: 200, y: 10, w: 400, h: 580 };
  const p3 = placeItemControls(tall, cl, view);
  assert.equal(p3.side, "left");
  assert.equal(overlaps(p3, tall), false);
  const full = { x: 0, y: 0, w: 800, h: 600 };
  assert.equal(placeItemControls(full, cl, view).side, "inside");
  // right edge: the cluster is clamped into the frame
  const edge = placeItemControls({ x: 700, y: 200, w: 90, h: 80 }, cl, view);
  assert.ok(edge.x + cl.w <= view.w - 4 && edge.x >= 4);
});

test("every addable block's defaults pass parseSectionInput (first autosave is valid)", () => {
  const defs = listBlockDefinitions().filter((d) => !d.core);
  assert.ok(defs.length >= 11);
  for (const def of defs) {
    assert.ok(def.defaults, `${def.type} has defaults`);
    const key = generateBlockKey(def.type, new Set());
    const spec = blockSpec(def.type, key)!;
    const doc: EditorDoc = { order: [key], hidden: [], fields: { [key]: { ...def.defaults! } }, blocks: { [key]: { type: def.type, added: true } } };
    const v = docToSaveValues(spec, doc, key);
    const r = parseSectionInput(spec, v, SECTION_ICON_NAMES);
    assert.equal(r.ok, true, `${def.type}: ${JSON.stringify(r.ok ? {} : r.errors)}`);
  }
});

test("add / paste / duplicate apply the defaults; an owner's values win; undo removes them", () => {
  const doc: EditorDoc = { order: [], hidden: [], fields: {} };
  const key = generateBlockKey("faq", new Set());
  const added = applyCommand(doc, { type: "layout", op: { op: "add", pageKey: "home", blockType: "faq", key, index: 0 } })!;
  assert.equal(added.doc.fields[key].headline, "Frequently asked questions");
  assert.equal(added.doc.fields[key]["list:items:0:question"], "New question");
  assert.deepEqual(applyPatches(added.doc, added.inverse), doc);
  const k2 = generateBlockKey("banner", new Set([key]));
  const pasted = applyCommand(added.doc, { type: "layout", op: { op: "paste", pageKey: "home", blockType: "banner", key: k2, index: 1, content: { headline: "Mine" } } })!;
  assert.deepEqual(pasted.doc.fields[k2], { headline: "Mine" }, "a pasted block keeps its copied content");
  const blank = applyCommand(added.doc, { type: "layout", op: { op: "paste", pageKey: "home", blockType: "banner", key: generateBlockKey("banner", new Set([key, k2])), index: 1, content: {} } })!;
  assert.equal(Object.values(blank.doc.fields).some((f) => f.headline === "New section"), true, "an empty paste gets the starter content");
  const k3 = generateBlockKey("banner", new Set([key, k2]));
  const dup = applyCommand(pasted.doc, { type: "layout", op: { op: "duplicate", pageKey: "home", key: k2, newKey: k3 } })!;
  assert.equal(dup.doc.fields[k3].headline, "Mine");
});

test("LIST_IMAGE_FIELD_RE uses \\d{1,2} (list image fields of items 0..99 are accepted)", () => {
  assert.match(read("lib/editor/commands.ts"), /LIST_IMAGE_FIELD_RE = [^\n]*:\\d\{1,2\}:/);
  const doc: EditorDoc = { order: ["gallery-abcd1234"], hidden: [], fields: { "gallery-abcd1234": { "list:images:11:image": "https://x/y.jpg" } } };
  assert.ok(applyCommand(doc, { type: "replace-image", key: "gallery-abcd1234", field: "list:images:11:image", url: "https://x/z.jpg" }));
  assert.ok(applyCommand(doc, { type: "remove-image", key: "gallery-abcd1234", field: "list:images:11:image" }));
  assert.equal(applyCommand(doc, { type: "replace-image", key: "gallery-abcd1234", field: "list:images:d11:image", url: "https://x/z.jpg" }), null);
});

// ---- Home / About render non-core blocks from the "main" slot (gap 7) ----------------------------------------------------------------------------
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BlockSlot } from "../../components/storefront/edit/BlockSlot.tsx";
import { BlockRenderer } from "../../components/storefront/blocks/BlockRenderer.tsx";

const T = "tenant-abc123";
const imgRow = { sectionKey: "image-text-abcd1234", blockType: "image-text", headline: "New section", subheadline: null, body: JSON.stringify({ text: "Hello there" }), imageUrl: null, imageAlt: null, variant: null, style: null, deviceVisibility: null };

test("visitor HTML is unchanged: an empty main slot renders NO markup; blocks render without edit attributes", () => {
  assert.equal(renderToStaticMarkup(React.createElement(BlockSlot, { slot: "main", editMode: false }, null)), "");
  const visitor = renderToStaticMarkup(React.createElement(BlockSlot, { slot: "main", editMode: false }, React.createElement(BlockRenderer, { blocks: [imgRow], pageKey: "home", tenantId: T, editMode: false })));
  assert.match(visitor, /New section/);
  assert.ok(!visitor.includes("data-cms") && !visitor.includes("data-cms-slot"));
});

test("edit mode: the slot wrapper and data-cms attributes exist ONLY in edit mode", () => {
  const edit = renderToStaticMarkup(React.createElement(BlockSlot, { slot: "main", editMode: true }, React.createElement(BlockRenderer, { blocks: [imgRow], pageKey: "home", tenantId: T, editMode: true })));
  assert.match(edit, /data-cms-slot="main"/);
  assert.match(edit, /data-cms-section="image-text-abcd1234"/);
  assert.match(edit, /data-cms="headline"|data-cms-field="headline"/);
});

test("static: Home and About mount the main slot after the core sections", () => {
  for (const [f, pk] of [["app/(storefront)/(home)/page.tsx", "home"], ["app/(storefront)/our-story/page.tsx", "about"]]) {
    const src = read(f);
    assert.match(src, new RegExp(`<SlotBlocks pageKey="${pk}" slot="main"`));
    assert.match(src, /<BlockSlot slot="main" editMode=\{editMode\}>/);
  }
});

import { hasSeenTour, markTourSeen, stepAfter, tourSuppressed } from "../../lib/editor/tour.ts";
test("tour: non-modal for the canvas, ?tour=0, skip / done are remembered, test ids exist", () => {
  const src = read("components/dashboard/editor/panels/Tour.tsx");
  assert.match(src, /className="pointer-events-none fixed inset-0"/, "wrapper never takes pointer events");
  assert.match(src, /pointer-events-none absolute inset-0 bg-foreground\/10/, "backdrop never takes pointer events");
  assert.match(src, /pointer-events-auto absolute flex w-80/, "only the card takes pointer events");
  assert.ok(!/aria-modal="true"/.test(src));
  for (const id of ["tour", "tour-card", "tour-backdrop", "tour-skip", "tour-next"]) assert.ok(src.includes(`data-testid="${id}"`), id);
  assert.match(src, /e\.key === "Escape"/);
  assert.equal(tourSuppressed("?tour=0"), true);
  assert.equal(tourSuppressed("?page=home&tour=0"), true);
  assert.equal(tourSuppressed("?tour=1"), false);
  assert.equal(tourSuppressed(""), false);
  assert.match(read("components/dashboard/editor/panels/EditorFlows.tsx"), /!tourSuppressed\(window\.location\.search\)/);
  const mem = new Map<string, string>();
  const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(hasSeenTour(st, "u1"), false);
  assert.equal(stepAfter(4, "next"), null);
  markTourSeen(st, "u1"); // endTour() does this for Skip, Escape and Done alike
  assert.equal(hasSeenTour(st, "u1"), true);
  assert.match(read("components/dashboard/editor/panels/EditorFlows.tsx"), /const endTour = \(\) => \{\s*setTourOpen\(false\);\s*try \{ markTourSeen/);
});

import { getSectionSpec } from "../../lib/cms/blocks/registry.ts";
test("a blank item of a list with an icon field starts with a valid icon (live finding: '' is refused by the server)", () => {
  const spec = getSectionSpec("home", "why-choose")!.lists[0];
  const doc: EditorDoc = { order: ["why-choose"], hidden: [], fields: { "why-choose": {} } };
  const r = applyCommand(doc, { type: "layout", op: addItemOp("why-choose", spec) })!;
  assert.ok(SECTION_ICON_NAMES.includes(r.doc.fields["why-choose"]["list:items:0:icon"]));
  assert.equal(r.doc.fields["why-choose"]["list:items:0:title"], "");
});

import { neighbourSides } from "../../lib/editor/item-controls-placement.ts";
test("placement: a first-row item (neighbour only below) puts the cluster BELOW, never on the heading above; later rows use the gap above", () => {
  const view = { w: 800, h: 700 };
  const cl = { w: 120, h: 32 };
  const row1 = [{ x: 20, y: 200, w: 300, h: 100 }, { x: 340, y: 200, w: 300, h: 100 }];
  const row2 = [{ x: 20, y: 316, w: 300, h: 100 }, { x: 340, y: 316, w: 300, h: 100 }];
  const all = [...row1, ...row2];
  assert.deepEqual(neighbourSides(row1[0], all), { above: false, below: true });
  assert.deepEqual(neighbourSides(row2[0], all), { above: true, below: false });
  assert.equal(placeItemControls(row1[0], cl, view, neighbourSides(row1[0], all)).side, "below");
  assert.equal(placeItemControls(row2[0], cl, view, neighbourSides(row2[0], all)).side, "above");
});
