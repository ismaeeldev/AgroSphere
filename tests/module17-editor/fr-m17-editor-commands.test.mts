// Module 17.2: dispatch(command) skeleton, inverse patches and the undo / redo store. Property-style with a fixed seed: any command sequence
// followed by undo-all returns the exact starting document, and redo-all returns the exact final one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COALESCE_WINDOW_MS, HISTORY_LIMIT, applyCommand, applyPatches, pushHistory, type Command, type EditorDoc, type HistoryEntry } from "../../lib/editor/commands.ts";
import { useEditorStore } from "../../stores/editorStore.ts";

const base = (): EditorDoc => ({ order: ["hero", "why-us", "faq", "contact"], hidden: [], fields: {} });
const same = (a: unknown, b: unknown) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test("move-section: forward patches, inverse patches, clamping and no-ops", () => {
  const doc = base();
  const a = applyCommand(doc, { type: "move-section", key: "hero", toIndex: 2 })!;
  assert.deepEqual(a.doc.order, ["why-us", "faq", "hero", "contact"]);
  assert.deepEqual(applyPatches(a.doc, a.inverse), doc);
  assert.deepEqual(applyCommand(doc, { type: "move-section", key: "hero", toIndex: 99 })!.doc.order, ["why-us", "faq", "contact", "hero"]);
  assert.equal(applyCommand(doc, { type: "move-section", key: "hero", toIndex: 0 }), null);
  assert.equal(applyCommand(doc, { type: "move-section", key: "ghost", toIndex: 1 }), null);
  same(doc, base()); // the input document is never mutated
});

test("set-hidden and set-field", () => {
  const doc = base();
  const h = applyCommand(doc, { type: "set-hidden", key: "faq", hidden: true })!;
  assert.deepEqual(h.doc.hidden, ["faq"]);
  assert.deepEqual(applyPatches(h.doc, h.inverse).hidden, []);
  assert.equal(applyCommand(h.doc, { type: "set-hidden", key: "faq", hidden: true }), null);
  const f = applyCommand(doc, { type: "set-field", key: "hero", field: "headline", value: "Hello" })!;
  assert.equal(f.doc.fields.hero.headline, "Hello");
  const back = applyPatches(f.doc, f.inverse);
  assert.equal(back.fields.hero?.headline, undefined);
});

test("prototype-pollution keys and bad field names are refused", () => {
  const doc = base();
  assert.equal(applyCommand(doc, { type: "set-field", key: "hero", field: "__proto__", value: "x" }), null);
  assert.equal(applyCommand(doc, { type: "set-field", key: "hero", field: "constructor", value: "x" }), null);
  assert.equal(applyCommand(doc, { type: "set-field", key: "hero", field: "a.b", value: "x" }), null);
  const polluted = applyPatches(doc, [{ path: ["__proto__", "polluted"], value: 1 }]);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal((polluted as unknown as Record<string, unknown>).polluted, undefined);
});

test("property: random command sequences, undo-all is identity and redo-all restores the end state (500 sequences)", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed);
    let doc = base();
    const start = base();
    const past: HistoryEntry[] = [];
    const n = 1 + Math.floor(r() * 30);
    for (let i = 0; i < n; i++) {
      const keys = doc.order;
      const key = keys[Math.floor(r() * keys.length)];
      const pick = r();
      const cmd: Command = pick < 0.4 ? { type: "move-section", key, toIndex: Math.floor(r() * (keys.length + 2)) - 1 } : pick < 0.7 ? { type: "set-hidden", key, hidden: r() < 0.5 } : { type: "set-field", key, field: ["headline", "body"][Math.floor(r() * 2)], value: r() < 0.2 ? "" : `v${Math.floor(r() * 5)}` };
      const a = applyCommand(doc, cmd);
      if (!a) continue;
      doc = a.doc;
      past.push({ patches: a.patches, inverse: a.inverse, label: a.label, at: i * 10_000 });
    }
    const end = doc;
    for (let i = past.length - 1; i >= 0; i--) doc = applyPatches(doc, past[i].inverse);
    same(doc, start);
    for (const e of past) doc = applyPatches(doc, e.patches);
    same(doc, end);
  }
});

test("history: typing coalesces inside the window, not outside; capped at the limit", () => {
  const e = (at: number, v: string, inv: string): HistoryEntry => ({ patches: [{ path: ["fields", "hero", "headline"], value: v }], inverse: [{ path: ["fields", "hero", "headline"], value: inv }], label: "field:hero.headline", coalesceKey: "hero.headline", at });
  let past = pushHistory([], e(0, "a", ""));
  past = pushHistory(past, e(COALESCE_WINDOW_MS - 1, "ab", "a"));
  assert.equal(past.length, 1);
  assert.equal((past[0].inverse[0].value as string), "", "the merged step undoes back to the ORIGINAL value");
  assert.equal((past[0].patches[0].value as string), "ab");
  past = pushHistory(past, e(COALESCE_WINDOW_MS * 5, "abc", "ab"));
  assert.equal(past.length, 2);
  let many: HistoryEntry[] = [];
  for (let i = 0; i < HISTORY_LIMIT + 25; i++) many = pushHistory(many, { patches: [], inverse: [], label: `x:${i}`, at: i * 10_000 });
  assert.equal(many.length, HISTORY_LIMIT);
});

test("store: dispatch / undo / redo, redo cleared by a new edit, read-only and ended sessions refuse writes, live region text", async () => {
  const st = () => useEditorStore.getState();
  st().init({ bootKey: "t", pageKey: "home", device: "desktop", selection: null, doc: base(), readOnly: false });
  assert.equal(st().dirty, false);
  assert.equal(st().dispatch({ type: "move-section", key: "hero", toIndex: 2 }), true);
  assert.equal(st().dispatch({ type: "set-hidden", key: "faq", hidden: true }), true);
  assert.deepEqual(st().doc.order, ["why-us", "faq", "hero", "contact"]);
  assert.equal(st().dirty, true);
  assert.equal(st().undo(), true);
  assert.deepEqual(st().doc.hidden, []);
  assert.equal(st().future.length, 1);
  assert.equal(st().redo(), true);
  assert.deepEqual(st().doc.hidden, ["faq"]);
  st().undo();
  assert.equal(st().dispatch({ type: "move-section", key: "contact", toIndex: 0 }), true);
  assert.equal(st().future.length, 0, "a new edit clears redo");
  st().undo();
  st().undo();
  assert.deepEqual(st().doc, base());
  assert.equal(st().dirty, false);
  assert.equal(st().undo(), false);
  assert.equal(st().redo(), true);
  st().setSessionEnded(true);
  assert.equal(st().dispatch({ type: "move-section", key: "hero", toIndex: 1 }), false);
  st().setSessionEnded(false);
  st().init({ bootKey: "t", pageKey: "home", device: "desktop", selection: null, doc: base(), readOnly: true });
  assert.equal(st().dispatch({ type: "move-section", key: "hero", toIndex: 1 }), false);
  assert.equal(st().past.length, 0);
});

test("store: announcements are throttled to one per 800 ms and the newest text wins", async () => {
  const st = () => useEditorStore.getState();
  st().init({ bootKey: "t", pageKey: "home", device: "desktop", selection: null, doc: base(), readOnly: false });
  await new Promise((r) => setTimeout(r, 900));
  st().announce("first");
  assert.equal(st().announcement.text, "first");
  st().announce("second");
  st().announce("third");
  assert.equal(st().announcement.text, "first", "held back inside the 800 ms window");
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(st().announcement.text, "third");
});
