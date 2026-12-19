// Module 17.2 / 17.16 section 4: the shortcuts table has no duplicate key combos (per scope), never takes over the browser's Ctrl+R/W/T,
// matches the documented map, and the event -> combo mapping works on both platforms.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RESERVED_COMBOS, SHORTCUTS, comboFromEvent, matchShortcut } from "../../lib/editor/shortcuts.ts";
import { STRINGS } from "../../lib/editor/strings.ts";

test("no duplicate combo inside one scope, and no duplicate action", () => {
  const seen = new Map<string, string>();
  for (const s of SHORTCUTS) for (const c of s.combos) {
    const k = `${s.scope}:${c}`;
    assert.ok(!seen.has(k), `${k} is used by both ${seen.get(k)} and ${s.action}`);
    seen.set(k, s.action);
  }
  assert.equal(new Set(SHORTCUTS.map((s) => s.action)).size, SHORTCUTS.length);
});

test("a global combo is not reused by another scope's shortcut either (no hidden overlaps)", () => {
  const globals = new Set(SHORTCUTS.filter((s) => s.scope === "global").flatMap((s) => s.combos));
  for (const s of SHORTCUTS.filter((x) => x.scope !== "global")) for (const c of s.combos) assert.ok(!globals.has(c), `${c} (${s.action}) shadows a global shortcut`);
});

test("browser reserved keys are never taken", () => {
  for (const s of SHORTCUTS) for (const c of s.combos) assert.ok(!RESERVED_COMBOS.includes(c), `${s.action} takes ${c}`);
});

test("every label id exists in the strings dictionary; combos are lower-case", () => {
  for (const s of SHORTCUTS) {
    assert.ok(s.label in STRINGS, s.label);
    for (const c of s.combos) assert.equal(c, c.toLowerCase());
  }
});

test("the 17.16 map: undo/redo, save, publish, devices, panels, help, text-safe keys", () => {
  const by = (a: string) => SHORTCUTS.find((s) => s.action === a)!;
  assert.deepEqual(by("undo").combos, ["mod+z"]);
  assert.deepEqual(by("redo").combos, ["mod+shift+z", "ctrl+y"]);
  assert.deepEqual(by("save").combos, ["mod+s"]);
  assert.deepEqual(by("publish").combos, ["mod+shift+p"]);
  assert.deepEqual(by("preview").combos, ["mod+shift+v"]);
  assert.deepEqual([by("desktop").combos[0], by("tablet").combos[0], by("phone").combos[0]], ["alt+1", "alt+2", "alt+3"]);
  assert.deepEqual([by("fit").combos[0], by("zoom100").combos[0]], ["mod+0", "mod+1"]);
  assert.deepEqual([by("leftPanel").combos[0], by("rightPanel").combos[0]], ["mod+\\", "mod+shift+\\"]);
  assert.deepEqual(by("help").combos, ["?"]);
  assert.deepEqual(by("delete").combos, ["delete", "backspace"]);
  assert.deepEqual(SHORTCUTS.filter((s) => s.textSafe).map((s) => s.action).sort(), ["parent", "save", "undo"]);
});

test("event to combo, matching, and the Windows-only ctrl+y", () => {
  const ev = (o: Partial<KeyboardEvent> & { key: string }) => ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: "", ...o });
  assert.equal(comboFromEvent(ev({ key: "z", ctrlKey: true }), false), "mod+z");
  assert.equal(comboFromEvent(ev({ key: "Z", ctrlKey: true, shiftKey: true }), false), "mod+shift+z");
  assert.equal(comboFromEvent(ev({ key: "z", metaKey: true }), true), "mod+z");
  assert.equal(comboFromEvent(ev({ key: "?", shiftKey: true }), false), "?");
  assert.equal(comboFromEvent(ev({ key: "¡", altKey: true, code: "Digit1" }), false), "alt+1");
  assert.equal(comboFromEvent(ev({ key: "|", ctrlKey: true, shiftKey: true }), false), "mod+shift+\\");
  assert.equal(matchShortcut("mod+z", ["global"], false)?.action, "undo");
  assert.equal(matchShortcut("ctrl+y", ["global"], false)?.action, "redo");
  assert.equal(matchShortcut("ctrl+y", ["global"], true), null);
  assert.equal(matchShortcut("tab", ["global"]), null);
  assert.equal(matchShortcut("tab", ["outline"])?.action, "nextBlock");
  assert.equal(matchShortcut("mod+r", ["global"]), null);
});
