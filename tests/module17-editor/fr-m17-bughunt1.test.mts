// Module 17 bug hunt 1: regression tests for the fixes (pure logic + source-shape checks; no browser, no network).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fitRectsPayload, needsScroll } from "../../lib/cms/editor-bridge-logic.ts";
import { MAX_RECTS_BYTES, envelope, parseBridgeMessage } from "../../lib/cms/editor-protocol.ts";
import { computeOverlay } from "../../lib/editor/canvas-geometry.ts";
import { canvasReducer, initialMachine, type CanvasEvent } from "../../lib/editor/canvas-state.ts";
import { comboFromEvent } from "../../lib/editor/shortcuts.ts";

const rect = (i: number) => ({ sectionKey: `very-long-section-key-number-${String(i).padStart(3, "0")}-abcdefghij`, top: 1000 * i, left: 0, width: 1280, height: 560 });
const payload = (n: number, l: number) => ({
  pageKey: "home" as const, scrollY: 0, docHeight: 60000, viewport: { w: 1280, h: 800 },
  blocks: Array.from({ length: n }, (_, i) => rect(i)),
  locked: Array.from({ length: l }, (_, i) => ({ locked: "products" as const, top: 100 * i, left: 0, width: 1200, height: 300 })),
  field: null,
});

test("B-02: a maximal rects payload is trimmed to fit the 8 KB host cap instead of being rejected whole", () => {
  const big = payload(60, 30);
  assert.equal(parseBridgeMessage(envelope("rects", big)).ok, false, "the untrimmed payload really is too large");
  const fit = fitRectsPayload(big);
  const r = parseBridgeMessage(envelope("rects", fit));
  assert.equal(r.ok, true);
  assert.ok(JSON.stringify(envelope("rects", fit)).length <= MAX_RECTS_BYTES);
  assert.ok(fit.blocks.length > 20, "most blocks survive");
  assert.deepEqual(fit.blocks[0], big.blocks[0], "the head (what is on screen first) is kept");
  assert.equal(fitRectsPayload(payload(5, 2)).blocks.length, 5, "a normal page is returned untouched");
});

test("B-05: scroll-to only scrolls when the block is mostly off screen", () => {
  assert.equal(needsScroll(100, 400, 0, 800), false, "fully visible");
  assert.equal(needsScroll(2000, 400, 0, 800), true, "below the view");
  assert.equal(needsScroll(600, 600, 0, 800), true, "only 200 of 600 visible");
  assert.equal(needsScroll(0, 3000, 0, 800), false, "a block taller than the view whose top fills it stays put");
  assert.equal(needsScroll(0, 0, 0, 0), true);
});

test("C-01: overlay is empty when the cached rects belong to another page", () => {
  const rects = payload(2, 0);
  const sel = { kind: "section" as const, key: rects.blocks[0].sectionKey };
  assert.ok(computeOverlay(rects, 0, 1, sel, null, 1280, 800).selection, "no page given: unchanged behaviour");
  assert.ok(computeOverlay(rects, 0, 1, sel, null, 1280, 800, "home").selection);
  const other = computeOverlay(rects, 0, 1, sel, rects.blocks[1].sectionKey, 1280, 800, "about");
  assert.deepEqual([other.selection, other.hover, other.locked.length], [null, null, 0]);
});

test("C-05: slow is a loading-only flag cleared by ready / failure / retry; timeout still fails", () => {
  const run = (m: ReturnType<typeof initialMachine>, ...evs: CanvasEvent["t"][]) => evs.reduce((a, t) => canvasReducer(a, { t } as CanvasEvent), m);
  const loading = run(initialMachine(), "session-ok");
  assert.equal(run(loading, "slow").slow, true);
  assert.equal(run(initialMachine(), "slow").slow, false, "not while waiting for the session");
  assert.equal(run(loading, "connected", "slow").slow, false, "a connected frame is not slow");
  assert.equal(run(loading, "slow", "ready").slow, false);
  const failed = run(loading, "slow", "timeout");
  assert.deepEqual([failed.phase, failed.slow], ["failed", false]);
  assert.equal(run(failed, "retry").slow, false);
  assert.equal(run(run(loading, "ready"), "slow").slow, false, "a ready canvas never turns slow");
});

test("K-01: a keydown without a key (autofill) does not throw", () => {
  assert.equal(comboFromEvent({ key: undefined as unknown as string, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: "" }, false), "");
  assert.equal(comboFromEvent({ key: "z", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: "KeyZ" }, false), "mod+z");
});

test("U-pointer: the bridge clears hover on pointerleave and removes the listener on stop", () => {
  const src = readFileSync(new URL("../../lib/cms/editor-bridge-core.ts", import.meta.url), "utf8");
  assert.match(src, /documentElement\.addEventListener\("pointerleave", onPointerLeave\)/);
  assert.match(src, /documentElement\.removeEventListener\("pointerleave", onPointerLeave\)/);
  assert.match(src, /let versionErrorSent = false/);
});

test("U-04/05: the top bar keeps one stable Fit label and truncates the page name; forced-colors rules exist", () => {
  const top = readFileSync(new URL("../../components/dashboard/editor/TopBar.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(top, /label=\{zoom === "fit" \? t\("shell\.zoom100"\)/, "a toggle button must not change its name when pressed");
  assert.match(top, /<span className="truncate">\{current\}<\/span>/);
  const css = readFileSync(new URL("../../lib/editor/tokens.css", import.meta.url), "utf8");
  assert.match(css, /@media \(forced-colors: active\)/);
  const rep = readFileSync(new URL("../../components/dashboard/editor/ReportProblemDialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(rep, /useState\(\(\) => \(\{ at:/, "the stamp is renewed per open");
});

import { installMutationGuard, wrapFetch } from "../../lib/cms/editor-bridge-logic.ts";

test("mutation guard: header on unsafe fetches only, init preserved, any headers shape", async () => {
  const calls: { input: unknown; init: any }[] = [];
  const f = wrapFetch(async (input, init) => { calls.push({ input, init }); return null; });
  await f("/a"); await f("/a", { method: "HEAD" });
  assert.equal(calls[0].init, undefined);
  assert.equal(calls[1].init.headers, undefined);
  await f("/a", { method: "post", body: "x", credentials: "include", headers: { "Content-Type": "application/json" } });
  await f("/a", { method: "PUT", headers: new Headers({ A: "1" }) });
  await f("/a", { method: "DELETE", headers: [["B", "2"]] });
  await f("/a", { method: "PATCH" });
  const h = (i: number) => calls[i].init.headers as Headers;
  assert.equal(h(2).get("x-editor-canvas"), "1");
  assert.equal(h(2).get("content-type"), "application/json");
  assert.equal(calls[2].init.body, "x");
  assert.equal(calls[2].init.credentials, "include");
  assert.equal(h(3).get("a"), "1");
  assert.equal(h(4).get("b"), "2");
  assert.equal(h(5).get("x-editor-canvas"), "1");
  await f(new Request("http://x.test/p", { method: "POST", headers: { C: "3" } }));
  assert.equal(h(6).get("x-editor-canvas"), "1");
  assert.equal(h(6).get("c"), "3");
});

test("mutation guard: install patches fetch and XHR, uninstall restores; bridge installs it", () => {
  const sent: string[][] = [];
  class X { open(_m: string, _u: string) {} send() {} setRequestHeader(k: string, v: string) { sent.push([k, v]); } }
  const orig = async () => null;
  const win: any = { fetch: orig, XMLHttpRequest: X };
  const undo = installMutationGuard(win);
  assert.notEqual(win.fetch, orig);
  const a = new X(); a.open("GET", "/"); a.send();
  const b = new X(); b.open("POST", "/"); b.send();
  assert.deepEqual(sent, [["X-Editor-Canvas", "1"]]);
  undo();
  assert.equal(win.fetch, orig);
  const c = new X(); c.open("POST", "/"); c.send();
  assert.equal(sent.length, 1);
  assert.match(readFileSync(new URL("../../lib/cms/editor-bridge-core.ts", import.meta.url), "utf8"), /installMutationGuard\(win as never\)/);
});
