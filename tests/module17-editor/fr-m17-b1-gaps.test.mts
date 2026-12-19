// Gap-fix B1: editable inventory for registry blocks, label through page-save, list-item editor logic, variant labels, product picker helpers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCommand, type EditorDoc } from "../../lib/editor/commands.ts";
import { blockSpec, buildEditorDoc, docToSaveValues, rowToDocPart, specsInDoc } from "../../lib/editor/doc-map.ts";
import { addItemOp, altMoveTarget, canAddItem, dropIndexFromY, itemTitle, moveItemOp, readItems, removeItemOp } from "../../lib/editor/list-items.ts";
import { applySaveOk, buildPageSave, makeBaseline } from "../../lib/editor/page-save.ts";
import { clampProductQuery, fieldsForIds, pickedIds, toPickerProduct } from "../../lib/editor/product-picker.ts";
import { variantLabelId, VARIANT_LABELS } from "../../lib/editor/variant-labels.ts";
import { STRINGS } from "../../lib/editor/strings.ts";
import { getBlockDefinition } from "../../lib/cms/blocks/registry.ts";

const row = (o: Record<string, unknown> = {}) => ({ headline: null, subheadline: null, body: null, imageUrl: null, imageAlt: null, ...o });
const GAL = "gallery-abcd1234";
const layoutBase = { slots: {}, hidden: [], removed: [], extraKeys: [], version: "none" };

test("every non-core block type has an editable spec built from the registry", () => {
  for (const type of ["rich-text", "image-text", "banner", "gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"]) {
    const spec = blockSpec(type, `${type}-abcd1234`);
    assert.ok(spec, type);
    assert.equal(spec!.lists.length, getBlockDefinition(type)!.fields.lists.length);
  }
  assert.equal(blockSpec("hero", "hero"), undefined, "core types are not registry blocks");
});

test("a stored registry block is hydrated from its row and saved back by docToSaveValues", () => {
  const body = JSON.stringify({ items: [{ question: "Q1", answer: "A1" }, { question: "Q2", answer: "A2" }] });
  const doc = buildEditorDoc("home", { sections: [] }, null, [], [{ key: "faq-abcd1234", type: "faq", row: row({ headline: "Help", body, label: "My FAQ" }) }]);
  assert.deepEqual(doc.order, ["faq-abcd1234"]);
  assert.equal(doc.fields["faq-abcd1234"]["list:items:1:answer"], "A2");
  assert.equal(doc.blocks!["faq-abcd1234"].label, "My FAQ");
  const spec = specsInDoc("home", doc)[0];
  const v = docToSaveValues(spec, doc, "faq-abcd1234");
  assert.equal(v.headline, "Help");
  assert.deepEqual(v.lists!.items, [{ question: "Q1", answer: "A1" }, { question: "Q2", answer: "A2" }]);
  assert.equal(v.label, "My FAQ");
});

test("added blocks (add / duplicate) send their values and label in page-save, with the layout.added entry", () => {
  let doc: EditorDoc = { order: [], hidden: [], fields: {} };
  const base = makeBaseline("home", doc, {}, layoutBase);
  doc = applyCommand(doc, { type: "layout", op: { op: "add", pageKey: "home", blockType: "gallery", key: GAL, index: 0 } })!.doc;
  doc = applyCommand(doc, { type: "layout", op: { op: "add-item", key: GAL, list: "images", max: 12, fields: ["image", "alt", "decorative"] } })!.doc;
  doc = applyCommand(doc, { type: "set-field", key: GAL, field: "list:images:0:alt", value: "A field" })!.doc;
  doc = applyCommand(doc, { type: "layout", op: { op: "rename", key: GAL, label: "Farm photos" } })!.doc;
  const built = buildPageSave("home", doc, base)!;
  assert.deepEqual(built.body.layout!.added, [{ key: GAL, type: "gallery" }]);
  const sent = built.body.sections[GAL];
  assert.ok(sent, "values for the added key are sent");
  assert.equal(sent.expectedVersion, "none");
  assert.equal(sent.values.label, "Farm photos");
  assert.equal(sent.values.lists!.images[0].alt, "A field");
  // after the save the document is clean: nothing more to send
  const next = applySaveOk(base, built, { versions: { [GAL]: "1" }, draftLayoutVersion: "v2" });
  assert.equal(buildPageSave("home", doc, next), null);
});

test("rename is dirty-tracked, and clearing a stored name is sent as an empty label", () => {
  const doc0 = buildEditorDoc("home", { sections: [] }, null, [], [{ key: "divider-abcd1234", type: "divider", row: row({ label: "Break" }) }]);
  const base = makeBaseline("home", doc0, { "divider-abcd1234": 3 }, { ...layoutBase, extraKeys: ["divider-abcd1234"] });
  assert.equal(buildPageSave("home", doc0, base), null);
  const renamed = applyCommand(doc0, { type: "layout", op: { op: "rename", key: "divider-abcd1234", label: "Other" } })!.doc;
  assert.equal(buildPageSave("home", renamed, base)!.body.sections["divider-abcd1234"].values.label, "Other");
  const cleared = applyCommand(doc0, { type: "layout", op: { op: "rename", key: "divider-abcd1234", label: "" } })!.doc;
  const b = buildPageSave("home", cleared, base)!;
  assert.equal(b.body.sections["divider-abcd1234"].values.label, "");
  assert.equal(buildPageSave("home", cleared, applySaveOk(base, b, {})), null, "stable after the save");
});

test("core section labels hydrate from rows too", () => {
  const spec = { key: "x", label: "x", description: "", live: true, bodyMode: "text" as const, hasImage: false, bodyFields: [], lists: [] };
  assert.equal(rowToDocPart(spec, row({ label: "  Hello " })).label, "Hello");
  assert.equal(rowToDocPart(spec, row()).label, undefined);
});

test("list-item editor logic: read, caps, add, move, remove, duplicate, Alt+Arrow targets", () => {
  const spec = getBlockDefinition("faq")!.fields.lists[0];
  let doc: EditorDoc = { order: ["faq-abcd1234"], hidden: [], fields: { "faq-abcd1234": {} }, blocks: { "faq-abcd1234": { type: "faq" } } };
  const key = "faq-abcd1234";
  for (let i = 0; i < 3; i++) doc = applyCommand(doc, { type: "layout", op: addItemOp(key, spec) })!.doc;
  assert.equal(readItems(doc.fields[key], spec).length, 3);
  doc = applyCommand(doc, { type: "set-field", key, field: "list:items:0:question", value: "first" })!.doc;
  doc = applyCommand(doc, { type: "layout", op: moveItemOp(key, "items", 0, 2) })!.doc;
  assert.equal(readItems(doc.fields[key], spec)[2].question, "first");
  doc = applyCommand(doc, { type: "layout", op: removeItemOp(key, "items", 2) })!.doc;
  assert.equal(readItems(doc.fields[key], spec).length, 2);
  // the cap: a list at max refuses add (undo of remove is the identity, covered by the command property tests)
  assert.equal(canAddItem(15, spec), false);
  assert.equal(applyCommand(doc, { type: "layout", op: { ...addItemOp(key, spec), max: 2 } }), null);
  assert.equal(altMoveTarget(1, "ArrowUp", 3), 0);
  assert.equal(altMoveTarget(0, "ArrowUp", 3), null);
  assert.equal(altMoveTarget(2, "ArrowDown", 3), null);
  assert.equal(altMoveTarget(1, "a", 3), null);
  assert.equal(itemTitle(spec, { question: "", answer: "" }, 1), "Question 2");
  assert.equal(dropIndexFromY(5, [10, 30, 50]), 0);
  assert.equal(dropIndexFromY(100, [10, 30, 50]), 2);
});

test("list item images can be replaced and removed through the image commands", () => {
  const key = "gallery-abcd1234";
  const doc: EditorDoc = { order: [key], hidden: [], fields: { [key]: { "list:images:0:alt": "x", "list:images:0:image": "" } }, blocks: { [key]: { type: "gallery" } } };
  const a = applyCommand(doc, { type: "replace-image", key, field: "list:images:0:image", url: "https://cdn.example/a.jpg" })!;
  assert.equal(a.doc.fields[key]["list:images:0:image"], "https://cdn.example/a.jpg");
  assert.equal(applyCommand(a.doc, { type: "remove-image", key, field: "list:images:0:image" })!.doc.fields[key]["list:images:0:image"], "");
});

test("variant labels: every registry variant has a human label (never a raw id)", () => {
  for (const def of Object.values(getBlockDefinition("gallery") ? [getBlockDefinition("gallery")!, getBlockDefinition("faq")!, getBlockDefinition("feature-cards")!, getBlockDefinition("quotes")!, getBlockDefinition("divider")!, getBlockDefinition("contact-info")!, getBlockDefinition("image-text")!, getBlockDefinition("banner")!, getBlockDefinition("rich-text")!] : [])) {
    for (const v of def.variants) assert.ok(variantLabelId(v), `${def.type}/${v}`);
  }
  assert.equal(STRINGS[VARIANT_LABELS["cols-3"]], "3 columns");
  assert.equal(STRINGS[VARIANT_LABELS["image-right"]], "Image on the right");
});

test("product picker helpers: query clamp, ids, cap, mapping", () => {
  assert.equal(clampProductQuery("  neem\u0000 "), "neem");
  assert.equal(clampProductQuery(null), "");
  assert.equal(clampProductQuery("x".repeat(81)), null);
  assert.deepEqual(toPickerProduct({ id: "p1", name: "N", images: ["u", "v"] }), { id: "p1", name: "N", imageUrl: "u" });
  assert.deepEqual(pickedIds({ "list:items:0:productId": "a", "list:items:1:productId": "b" }), ["a", "b"]);
  assert.equal(Object.keys(fieldsForIds(Array.from({ length: 12 }, (_, i) => `p${i}`))).length, 8);
});
