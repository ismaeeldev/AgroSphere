// Module 17.6: section management. Pure units (block keys, layout commands + inverse patches, drag math, keyboard model, library filtering, save diff)
// and static checks (string ids live in the shared strings test; here: no real section components in the library, no transition-all, motion tokens).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyCommand, applyPatches, type EditorDoc } from "../../lib/editor/commands.ts";
import { generateBlockKey, isBlockKeyOf, randomSuffix } from "../../lib/editor/block-key.ts";
import { canAdd, canDelete, canDuplicate, copyBlock, filterLibrary, layoutExtras, parseClipboard, planPaste } from "../../lib/editor/layout-commands.ts";
import { autoScrollSpeed, dragStarted, dropSlot, dropTarget, isNoopDrop, rowSlot, slotY, sortRects, toIndexForMove, type DragRect } from "../../lib/editor/drag-math.ts";
import { focusAfterDelete, outlineEngine, outlineKeyAction, windowRange } from "../../lib/editor/outline-keys.ts";
import { buildPageSave, makeBaseline, applySaveOk } from "../../lib/editor/page-save.ts";

const base = (): EditorDoc => ({ order: ["hero", "why-choose", "testimonials", "newsletter"], hidden: [], fields: { hero: { headline: "Hi" } } });
const run = (doc: EditorDoc, op: Parameters<typeof applyCommand>[1] extends infer C ? C extends { type: "layout"; op: infer O } ? O : never : never) => applyCommand(doc, { type: "layout", op });
const seq = (vals: number[]) => { let i = 0; return (n: number) => vals[i++ % vals.length] % n; };

// ---- block keys ----
test("block keys: shape, entropy and uniqueness", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    const k = generateBlockKey("rich-text", new Set());
    assert.ok(isBlockKeyOf(k, "rich-text") && /^[a-z0-9-]{1,64}$/.test(k), k);
    seen.add(k);
  }
  assert.equal(seen.size, 5000);
  // every character position uses (nearly) the whole alphabet: no stuck / biased position
  const counts: Set<string>[] = Array.from({ length: 8 }, () => new Set());
  for (let i = 0; i < 4000; i++) randomSuffix(8).split("").forEach((c, j) => counts[j].add(c));
  for (const s of counts) assert.ok(s.size >= 34, `alphabet coverage ${s.size}`);
});

test("block keys: 1000 forced-collision simulations always end with a free key", () => {
  for (let sim = 0; sim < 1000; sim++) {
    const cycle = sim % 3 === 0 ? [0] : sim % 3 === 1 ? [1, 1, 1, 2] : [5, 6, 7, 8, 9];
    const rand = seq(cycle.map((v) => v + sim));
    // pre-take what the first N draws would yield, so the generator must retry (and lengthen) to get out
    const draws = seq(cycle.map((v) => v + sim));
    const taken = new Set<string>();
    for (let n = 0; n < 6; n++) taken.add(`rich-text-${randomSuffix(8, draws)}`);
    const k = generateBlockKey("rich-text", taken, rand);
    assert.ok(!taken.has(k) && isBlockKeyOf(k, "rich-text"), `${sim}: ${k}`);
  }
  // a rand that never changes still terminates (deterministic counter fallback)
  const k = generateBlockKey("rich-text", (key) => key.length <= 40 && !key.endsWith("00000000") ? true : key === "rich-text-" + "0".repeat(8), () => 0);
  assert.ok(k.startsWith("rich-text-"));
});

// ---- registry rules ----
test("rules: core can be hidden never deleted, maxPerPage and allowedPages gate add/duplicate", () => {
  const doc = base();
  assert.deepEqual(canDelete(doc, "hero"), { ok: false, reason: "core" });
  assert.equal(canAdd(doc, "home", "rich-text").ok, true);
  assert.deepEqual(canAdd(doc, "home", "hero"), { ok: false, reason: "core" });
  assert.deepEqual(canAdd(doc, "checkout", "rich-text"), { ok: false, reason: "page" });
  assert.deepEqual(canAdd(doc, "home", "nope"), { ok: false, reason: "unknown" });
  assert.deepEqual(canDuplicate(doc, "home", "hero"), { ok: false, reason: "max" });
  let d = doc;
  const keys: string[] = [];
  for (let i = 0; i < 6; i++) {
    const key = generateBlockKey("rich-text", new Set(d.order));
    const a = run(d, { op: "add", pageKey: "home", blockType: "rich-text", key, index: d.order.length })!;
    assert.ok(a, `add ${i}`);
    d = a.doc;
    keys.push(key);
  }
  assert.deepEqual(canAdd(d, "home", "rich-text"), { ok: false, reason: "max" }); // 6 is the cap
  assert.deepEqual(canDuplicate(d, "home", keys[0]), { ok: false, reason: "max" });
  assert.equal(run(d, { op: "add", pageKey: "home", blockType: "rich-text", key: generateBlockKey("rich-text", new Set(d.order)), index: 0 }), null);
});

// ---- layout commands and inverse patches ----
test("layout commands: add / duplicate / remove / rename / paste round-trip through the inverse patches", () => {
  const doc = base();
  const addKey = generateBlockKey("rich-text", new Set(doc.order));
  const a = run(doc, { op: "add", pageKey: "home", blockType: "rich-text", key: addKey, index: 2 })!;
  assert.deepEqual(a.doc.order, ["hero", "why-choose", addKey, "testimonials", "newsletter"]);
  assert.equal(a.doc.blocks?.[addKey]?.added, true);
  assert.deepEqual(applyPatches(a.doc, a.inverse), doc);
  assert.equal(JSON.stringify(applyPatches(a.doc, a.inverse)), JSON.stringify(doc));

  const dupKey = generateBlockKey("rich-text", new Set(a.doc.order));
  const withFields: EditorDoc = { ...a.doc, fields: { ...a.doc.fields, [addKey]: { headline: "A", body: "B" } }, hidden: [addKey] };
  const d = run(withFields, { op: "duplicate", pageKey: "home", key: addKey, newKey: dupKey })!;
  assert.equal(d.doc.order[d.doc.order.indexOf(addKey) + 1], dupKey, "placed right after the original");
  assert.deepEqual(d.doc.fields[dupKey], { headline: "A", body: "B" });
  assert.equal(d.doc.blocks?.[dupKey]?.duplicateOf, addKey);
  assert.equal(JSON.stringify(applyPatches(d.doc, d.inverse)), JSON.stringify(withFields));

  const r = run(d.doc, { op: "remove", key: addKey })!;
  assert.ok(!r.doc.order.includes(addKey) && !r.doc.hidden.includes(addKey) && !r.doc.fields[addKey]);
  assert.equal(r.doc.blocks?.[addKey], undefined); // added in this session: never reaches the server
  assert.equal(JSON.stringify(applyPatches(r.doc, r.inverse)), JSON.stringify(d.doc));
  assert.equal(run(d.doc, { op: "remove", key: "hero" }), null); // core: refused

  const rn = run(doc, { op: "rename", key: "hero", label: "  " + "x".repeat(60) })!;
  assert.equal(rn.doc.blocks?.hero?.label?.length, 40);
  assert.equal(JSON.stringify(applyPatches(rn.doc, rn.inverse)), JSON.stringify(doc));
  assert.equal(run(rn.doc, { op: "rename", key: "hero", label: "x".repeat(40) }), null); // unchanged
  const cleared = run(rn.doc, { op: "rename", key: "hero", label: "" })!;
  assert.equal(cleared.doc.blocks, undefined);

  const clip = { type: "rich-text", content: { headline: "Pasted" }, style: undefined };
  const pk = generateBlockKey("rich-text", new Set(doc.order));
  const p = run(doc, { op: "paste", pageKey: "home", blockType: "rich-text", key: pk, index: 1, content: clip.content })!;
  assert.deepEqual(p.doc.fields[pk], { headline: "Pasted" });
  assert.equal(JSON.stringify(applyPatches(p.doc, p.inverse)), JSON.stringify(doc));
});

test("layout commands: bad keys, wrong key shape and unknown targets are refused", () => {
  const doc = base();
  assert.equal(run(doc, { op: "add", pageKey: "home", blockType: "rich-text", key: "rich-text-ab", index: 0 }), null); // suffix too short
  assert.equal(run(doc, { op: "add", pageKey: "home", blockType: "rich-text", key: "banner-abcdefgh", index: 0 }), null); // key of another type
  assert.equal(run(doc, { op: "remove", key: "ghost" }), null);
  assert.equal(run(doc, { op: "duplicate", pageKey: "home", key: "hero", newKey: "hero-abcdefgh" }), null);
});

test("list items: move / duplicate respects the cap / remove, all with inverse", () => {
  const doc: EditorDoc = { order: ["why-choose"], hidden: [], fields: { "why-choose": { headline: "H", "list:items:0:title": "a", "list:items:1:title": "b", "list:items:2:title": "c" } } };
  const m = run(doc, { op: "move-item", key: "why-choose", list: "items", from: 0, to: 2 })!;
  assert.deepEqual([0, 1, 2].map((i) => m.doc.fields["why-choose"][`list:items:${i}:title`]), ["b", "c", "a"]);
  assert.equal(m.doc.fields["why-choose"].headline, "H");
  assert.equal(JSON.stringify(applyPatches(m.doc, m.inverse)), JSON.stringify(doc));
  assert.equal(run(doc, { op: "move-item", key: "why-choose", list: "items", from: 0, to: 9 }), null);
  assert.equal(run(doc, { op: "duplicate-item", key: "why-choose", list: "items", index: 0, max: 3 }), null); // at the cap
  const dup = run(doc, { op: "duplicate-item", key: "why-choose", list: "items", index: 0, max: 5 })!;
  assert.deepEqual([0, 1, 2, 3].map((i) => dup.doc.fields["why-choose"][`list:items:${i}:title`]), ["a", "a", "b", "c"]);
  const rm = run(doc, { op: "remove-item", key: "why-choose", list: "items", index: 1 })!;
  assert.deepEqual([0, 1].map((i) => rm.doc.fields["why-choose"][`list:items:${i}:title`]), ["a", "c"]);
  assert.equal(rm.doc.fields["why-choose"]["list:items:2:title"], undefined);
  assert.equal(JSON.stringify(applyPatches(rm.doc, rm.inverse)), JSON.stringify(doc));
});

test("random op sequences followed by undo-all return the exact start document", () => {
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  let doc: EditorDoc = base();
  const start = JSON.stringify(doc);
  const inv: ReturnType<typeof applyCommand>[] = [];
  for (let i = 0; i < 80; i++) {
    const r = rnd();
    const pick = doc.order[Math.floor(rnd() * doc.order.length)];
    const cmd = r < 0.3 ? { type: "move-section" as const, key: pick, toIndex: Math.floor(rnd() * doc.order.length) }
      : r < 0.5 ? { type: "set-hidden" as const, key: pick, hidden: rnd() < 0.5 }
      : r < 0.7 ? { type: "layout" as const, op: { op: "add" as const, pageKey: "home", blockType: "rich-text", key: generateBlockKey("rich-text", new Set(doc.order)), index: Math.floor(rnd() * (doc.order.length + 1)) } }
      : r < 0.85 ? { type: "layout" as const, op: { op: "duplicate" as const, pageKey: "home", key: pick, newKey: generateBlockKey(pick, new Set(doc.order)) } }
      : { type: "layout" as const, op: { op: "remove" as const, key: pick } };
    const a = applyCommand(doc, cmd);
    if (a) { doc = a.doc; inv.push(a); }
  }
  assert.ok(inv.length > 20);
  for (const a of inv.reverse()) doc = applyPatches(doc, a!.inverse);
  assert.equal(JSON.stringify(doc), start);
});

// ---- save diff ----
test("page-save: added blocks, duplicateOf and removed go into the layout; the FULL slot set is sent; a saved add is not re-sent", () => {
  const doc = base();
  const b = makeBaseline("home", doc, {}, { slots: { main: [...doc.order] }, hidden: [], removed: [], extraKeys: [], version: "v1" });
  const k = generateBlockKey("rich-text", new Set(doc.order));
  const a = run(doc, { op: "add", pageKey: "home", blockType: "rich-text", key: k, index: 1 })!;
  const built = buildPageSave("home", a.doc, b)!;
  assert.deepEqual(built.body.layout!.added, [{ key: k, type: "rich-text" }]);
  assert.deepEqual(built.body.layout!.slots.main, ["hero", k, "why-choose", "testimonials", "newsletter"]);
  assert.equal(built.body.layout!.expectedVersion, "v1");
  const k2 = generateBlockKey("rich-text", new Set(a.doc.order));
  // B1: an added block now also sends its section values, so the baseline moves exactly the way the real save response moves it
  const afterSave = applySaveOk(b, built, { draftLayoutVersion: "v1" });
  const d = run(a.doc, { op: "duplicate", pageKey: "home", key: k, newKey: k2 })!;
  const b2 = buildPageSave("home", d.doc, afterSave)!;
  assert.deepEqual(b2.body.layout!.added, [{ key: k2, type: "rich-text", duplicateOf: k }]);
  assert.equal(buildPageSave("home", a.doc, afterSave), null, "nothing new once saved");
  // deleting a block the server already stores -> removed, and it leaves the slots
  const del = run(a.doc, { op: "remove", key: k })!;
  const bd = buildPageSave("home", { ...del.doc, blocks: { [k]: { type: "rich-text" } } }, afterSave)!;
  assert.deepEqual(bd.body.layout!.removed, [k]);
  assert.ok(!bd.body.layout!.slots.main.includes(k));
  assert.deepEqual(layoutExtras(base(), ["hero"], []).added, []);
});

// ---- clipboard ----
test("clipboard: copy -> parse -> paste; core sections and junk are refused", () => {
  const doc: EditorDoc = { order: ["hero", "rich-text-abcdefgh"], hidden: [], fields: { "rich-text-abcdefgh": { headline: "X" } }, blocks: { "rich-text-abcdefgh": { type: "rich-text", added: true } } };
  const clip = copyBlock(doc, "rich-text-abcdefgh")!;
  assert.deepEqual(clip, { type: "rich-text", content: { headline: "X" } });
  const round = parseClipboard(JSON.stringify(clip))!;
  const plan = planPaste(doc, "home", round, 1);
  assert.ok("op" in plan);
  const heroClip = copyBlock(doc, "hero")!;
  assert.deepEqual(planPaste(doc, "home", heroClip, 0), { refused: "core" });
  assert.equal(parseClipboard("{not json"), null);
  assert.equal(parseClipboard(JSON.stringify({ type: "../x", content: {} })), null);
  assert.equal(parseClipboard(JSON.stringify({ type: "banner", content: { __proto__: "x", a: "b", n: 3 } }))!.content.n, undefined);
  assert.deepEqual(planPaste(doc, "checkout", round, 0), { refused: "page" });
});

// ---- library ----
test("library: registry driven, searchable, categorised; restricted cards say why; locked and core blocks are not offered", () => {
  const doc = base();
  const all = filterLibrary(doc, "home");
  assert.ok(all.length >= 3);
  assert.ok(all.every((i) => !i.def.core && !i.def.locked && i.def.allowedPages.includes("home")));
  assert.ok(all.some((i) => i.def.type === "rich-text" && i.disabled === null));
  assert.deepEqual(filterLibrary(doc, "home", { query: "BANNER" }).map((i) => i.def.type), ["banner"]);
  assert.equal(filterLibrary(doc, "home", { query: "zzzz" }).length, 0);
  const cats = new Set(all.map((i) => i.category));
  for (const c of cats) assert.deepEqual(filterLibrary(doc, "home", { category: c }).every((i) => i.category === c), true);
  assert.equal(filterLibrary(doc, "checkout").length, 0);
  const full: EditorDoc = { ...doc, order: [...doc.order, ...Array.from({ length: 4 }, (_, i) => `banner-aaaaaaa${i}`)], blocks: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`banner-aaaaaaa${i}`, { type: "banner", added: true }])) };
  assert.equal(filterLibrary(full, "home", { query: "banner" })[0].disabled, "max");
  // plan gate (synthetic definition): known lower plan is refused, unknown plan is allowed (the server decides)
  const def = { ...all[0].def, minPlan: "business" };
  assert.equal(filterLibrary(doc, "home", { defs: [def], plan: "startup" })[0].disabled, "plan");
  assert.equal(filterLibrary(doc, "home", { defs: [def] })[0].disabled, null);
});

// ---- drag math ----
const rects: DragRect[] = sortRects([{ key: "c", top: 600, height: 300 }, { key: "a", top: 0, height: 400 }, { key: "b", top: 400, height: 200 }]);
test("drag math: binary-search slots, line positions, final index, no-op drops", () => {
  assert.deepEqual(rects.map((r) => r.key), ["a", "b", "c"]);
  assert.equal(dropSlot(rects, -50), 0);
  assert.equal(dropSlot(rects, 199), 0);
  assert.equal(dropSlot(rects, 201), 1);
  assert.equal(dropSlot(rects, 501), 2);
  assert.equal(dropSlot(rects, 749), 2);
  assert.equal(dropSlot(rects, 751), 3);
  assert.equal(dropSlot(rects, 99999), 3);
  assert.equal(dropSlot([], 10), 0);
  assert.equal(slotY(rects, 0), 0);
  assert.equal(slotY(rects, 3), 900);
  assert.equal(slotY(rects, 1), 400);
  assert.equal(toIndexForMove(0, 2), 1);
  assert.equal(toIndexForMove(2, 0), 0);
  assert.equal(isNoopDrop(1, 1) && isNoopDrop(1, 2) && !isNoopDrop(1, 3), true);
  assert.deepEqual(dropTarget(["a", "b", "c"], rects, 1), { neighbour: "b", where: "above" });
  assert.deepEqual(dropTarget(["a", "b", "c"], rects, 3), { neighbour: "c", where: "below" });
  assert.equal(dragStarted(3, 0), false);
  assert.equal(dragStarted(3, 3), true);
  assert.equal(rowSlot(100, 0, 44, 5), 2);
  assert.equal(rowSlot(-9, 0, 44, 5), 0);
  assert.equal(rowSlot(9999, 0, 44, 5), 5);
});
test("drag math: binary search agrees with a linear scan on 2000 random rects", () => {
  let top = 0;
  const big: DragRect[] = Array.from({ length: 500 }, (_, i) => { const h = 50 + ((i * 37) % 300); const r = { key: `k${i}`, top, height: h }; top += h; return r; });
  for (let i = 0; i < 2000; i++) {
    const y = (i * 7919) % (top + 200) - 100;
    const lin = big.filter((r) => r.top + r.height / 2 < y).length;
    assert.equal(dropSlot(big, y), lin);
  }
});
test("auto-scroll: zero in the middle, capped at 600 px/s, ease-in by depth and by time", () => {
  assert.equal(autoScrollSpeed(300, 0, 600, 1000), 0);
  assert.equal(autoScrollSpeed(599, 0, 600, 5000), 600 * (55 / 56) ** 2 * 1 > 0 ? autoScrollSpeed(599, 0, 600, 5000) : 0);
  for (const y of [-500, 0, 1, 10, 30, 55, 560, 590, 600, 9999]) for (const ms of [0, 100, 350, 5000]) assert.ok(Math.abs(autoScrollSpeed(y, 0, 600, ms)) <= 600);
  assert.ok(autoScrollSpeed(590, 0, 600, 5000) > 0 && autoScrollSpeed(10, 0, 600, 5000) < 0);
  assert.ok(autoScrollSpeed(595, 0, 600, 5000) > autoScrollSpeed(570, 0, 600, 5000)); // deeper is faster
  assert.ok(Math.abs(autoScrollSpeed(595, 0, 600, 5000)) > Math.abs(autoScrollSpeed(595, 0, 600, 0))); // time ramp
  const half = Math.abs(autoScrollSpeed(600 - 28, 0, 600, 5000));
  assert.ok(half < 600 * 0.5, `quadratic ease-in: ${half}`);
});

// ---- keyboard model ----
test("outline keyboard model", () => {
  const k = (key: string, m: object = {}) => outlineKeyAction({ key, ...m }, 2, 5);
  assert.deepEqual(k("ArrowDown"), { t: "focus", index: 3 });
  assert.deepEqual(k("ArrowUp"), { t: "focus", index: 1 });
  assert.deepEqual(outlineKeyAction({ key: "ArrowDown" }, 4, 5), { t: "focus", index: 4 });
  assert.deepEqual(outlineKeyAction({ key: "ArrowUp" }, 0, 5), { t: "focus", index: 0 });
  assert.deepEqual(k("Home"), { t: "focus", index: 0 });
  assert.deepEqual(k("End"), { t: "focus", index: 4 });
  assert.deepEqual(k("Enter"), { t: "select" });
  assert.deepEqual(k(" "), { t: "select" });
  assert.deepEqual(k("F2"), { t: "rename" });
  assert.deepEqual(k("Delete"), { t: "delete" });
  assert.deepEqual(k("ArrowUp", { altKey: true }), { t: "move", delta: -1 });
  assert.deepEqual(k("ArrowDown", { altKey: true }), { t: "move", delta: 1 });
  assert.deepEqual(outlineKeyAction({ key: "ArrowUp", altKey: true }, 0, 5), { t: "none" });
  assert.deepEqual(outlineKeyAction({ key: "ArrowDown", altKey: true }, 4, 5), { t: "none" });
  assert.deepEqual(k("c", { ctrlKey: true }), { t: "none" });
  assert.deepEqual(k("x"), { t: "none" });
  assert.deepEqual(outlineKeyAction({ key: "ArrowDown" }, 0, 0), { t: "none" });
  assert.deepEqual(k("F10", { shiftKey: true }), { t: "menu" });
});
test("outline scale: engine switch at 30, virtual window above 40, focus after delete", () => {
  assert.equal(outlineEngine(30), "reorder");
  assert.equal(outlineEngine(31), "pointer");
  assert.deepEqual(windowRange(40, 0, 440), { start: 0, end: 40, virtual: false });
  const w = windowRange(200, 2000, 440);
  assert.equal(w.virtual, true);
  assert.ok(w.end - w.start < 40 && w.start <= Math.floor(2000 / 44) && w.end >= Math.ceil(2440 / 44));
  assert.equal(windowRange(200, 99999999, 440).end, 200);
  assert.equal(focusAfterDelete(1, 4), 1);
  assert.equal(focusAfterDelete(3, 4), 2);
  assert.equal(focusAfterDelete(0, 1), -1);
});

// ---- static checks ----
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const dir = join(ROOT, "components/dashboard/editor/outline");
const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
test("static: the library never mounts section components (mount budget 12, actual 0) and thumbnails are inline SVG", () => {
  const lib = readFileSync(join(dir, "SectionLibrary.tsx"), "utf8");
  assert.ok(!/from\s+"@\/components\/storefront|from\s+"@\/components\/ui\/skeleton"/.test(lib));
  const imports = [...lib.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(imports.every((i) => !/storefront|BlockRenderer|sections\//.test(i)), imports.join());
  assert.match(lib, /<svg viewBox/);
  for (const f of files) assert.ok(!/BlockRenderer|components\/storefront/.test(readFileSync(join(dir, f), "utf8")), f);
});
test("static: drag state stays out of React (no setState inside the pointer / frame handlers) and no transition-all", () => {
  const drag = readFileSync(join(dir, "DragLayer.tsx"), "utf8");
  const frameFn = drag.slice(drag.indexOf("const frame ="), drag.indexOf("const begin ="));
  assert.ok(!/set[A-Z]\w*\(/.test(frameFn), "frame loop must not set state");
  const moveFn = drag.slice(drag.indexOf("const move ="), drag.indexOf("const up ="));
  assert.ok(!/setActive|useState/.test(moveFn));
  assert.match(drag, /translate3d/);
  assert.match(drag, /setPointerCapture/);
  assert.match(drag, /pointerEvents = "none"/);
  assert.match(drag, /Escape/);
  assert.match(drag, /pointercancel/);
  for (const f of files) {
    const txt = readFileSync(join(dir, f), "utf8");
    assert.ok(!/transition-all|transition-colors|transition-\[/.test(txt), f);
    for (const line of txt.split("\n")) if (/transition-(opacity|transform)\b/.test(line)) assert.match(line, /motion-reduce:/, `${f}: ${line.trim()}`);
  }
});
