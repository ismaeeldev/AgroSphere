// Module 17 bug hunt 1: the deferred fixes (Canvas wiring, strings, shortcuts, bridge dedupe). Pure logic + source-shape checks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { CANVAS_HARD_TIMEOUT_MS, CANVAS_TIMEOUT_MS, canvasReducer, initialMachine } from "../../lib/editor/canvas-state.ts";
import { BROWSER_OVERLAP_ACTIONS, SHORTCUTS, mayIntercept } from "../../lib/editor/shortcuts.ts";
import { STRINGS } from "../../lib/editor/strings.ts";
import { CanvasBridgeHost } from "../../lib/editor/canvas-bridge.ts";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const canvas = src("components/dashboard/editor/Canvas.tsx");

test("C-01: paint passes the page key to computeOverlay", () => {
  assert.match(canvas, /computeOverlay\([^)]*st\.pageKey\)/);
});

test("C-05: slow at 5 s, hard fail at 20 s, still-loading line", () => {
  assert.ok(CANVAS_HARD_TIMEOUT_MS > CANVAS_TIMEOUT_MS);
  assert.match(canvas, /t: "slow"/);
  assert.match(canvas, /CANVAS_HARD_TIMEOUT_MS/);
  assert.match(canvas, /shell\.stillLoading/);
  let m = canvasReducer(canvasReducer(initialMachine(), { t: "session-ok" }), { t: "slow" });
  assert.equal(m.slow, true);
  assert.equal(m.phase, "loading");
  m = canvasReducer(m, { t: "timeout" });
  assert.equal(m.phase, "failed");
  assert.equal(m.slow, false);
});

test("C-06/C-08/C-09/C-10/C-07 wiring in Canvas.tsx", () => {
  assert.match(canvas, /wasOffline\.current && sessionRef\.current === "failed"/);
  assert.match(canvas, /\$\{machine\.attempt\}-\$\{readOnly/);
  assert.match(canvas, /t: "reset"/);
  assert.match(canvas, /lastDevice\.current === device/);
  assert.match(canvas, /keysRef\.current\?\.focus/);
  assert.match(canvas, /visibility: avail\.w > 0/);
});

test("reset event restarts a ready machine, but never leaves a terminal phase", () => {
  let m = canvasReducer(canvasReducer(initialMachine(), { t: "session-ok" }), { t: "ready" });
  assert.equal(m.phase, "ready");
  m = canvasReducer(m, { t: "reset" });
  assert.equal(m.phase, "waiting-session");
  assert.equal(m.attempt, 1);
  const dead = canvasReducer(m, { t: "update-required" });
  assert.equal(canvasReducer(dead, { t: "reset" }).phase, "update-required");
});

test("H-01: wrong-version messages call onState once", () => {
  const states: unknown[] = [];
  const frame = {} as Window;
  const listeners: ((e: MessageEvent) => void)[] = [];
  const win = { location: { origin: "http://x" }, addEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.push(l), removeEventListener() {} } as unknown as Window;
  const host = new CanvasBridgeHost({ win, getFrameWindow: () => frame, pageKey: "home", buildId: "b", onMessage() {}, onState: (s) => states.push(s) });
  host.start();
  const bad = { source: frame, origin: "http://x", data: { v: 99, type: "hello", payload: {} } } as unknown as MessageEvent;
  for (let i = 0; i < 5; i++) listeners[0](bad);
  assert.ok(states.length <= 1, `set called ${states.length} times`);
});

test("U-01/U-02/U-03/S-02: new strings exist and are used", () => {
  for (const id of ["shell.devices", "save.conflict", "shell.newTab", "shell.stillLoading", "shell.report.copyFailed"]) assert.ok((STRINGS as Record<string, string>)[id], id);
  assert.notEqual(STRINGS["shell.devices"], STRINGS["shell.canvasLabel"]);
  assert.ok(!/retry/i.test(STRINGS["save.conflict"]));
  assert.match(src("components/dashboard/editor/DeviceSwitcher.tsx"), /shell\.devices/);
  assert.match(src("components/dashboard/editor/SaveStatus.tsx"), /save\.conflict/);
  assert.ok(!src("components/dashboard/editor/TopBar.tsx").includes("(opens in a new tab)"));
  assert.match(src("components/dashboard/editor/ReportProblemDialog.tsx"), /shell\.report\.copyFailed/);
});

test("K: browser-overlap shortcuts only intercept inside the shell and never in text fields", () => {
  for (const a of ["find", "publish", "preview"] as const) assert.ok(BROWSER_OVERLAP_ACTIONS.includes(a));
  assert.ok(SHORTCUTS.some((s) => s.action === "publish" && s.combos[0] === "mod+shift+p"), "17.16 map kept");
  assert.equal(mayIntercept("undo", null), true);
  assert.equal(mayIntercept("find", null), false);
  assert.match(src("components/dashboard/editor/EditorShell.tsx"), /mayIntercept\(hit\.action, e\.target\)/);
});
