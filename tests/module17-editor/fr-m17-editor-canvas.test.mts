// Module 17.3 step 5: the real canvas. Pure geometry / overlay math, the load state machine, selection levels in the store, and static checks of
// the iframe attributes and the "no wildcard postMessage / no React render per rects message" rules. The browser journey is
// tests/module17-editor/fr-m17-editor-canvas-live.test.mts (BASE_URL-gated).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHIP_HEIGHT, MIN_FRAME_HEIGHT, MIN_SCALE, chipPlacement, computeOverlay, fitScale, frameHeight, isVisible, neighbourSection, sameBox, toBox } from "../../lib/editor/canvas-geometry.ts";
import { CANVAS_TIMEOUT_MS, canvasReducer, initialMachine, type CanvasEvent, type CanvasMachine } from "../../lib/editor/canvas-state.ts";
import { fieldLabel, firstFieldOf, sectionLabel } from "../../lib/editor/selection-labels.ts";
import { DEVICE_WIDTH } from "../../lib/editor/devices.ts";
import { useEditorStore } from "../../stores/editorStore.ts";
import type { RectsPayload } from "../../lib/cms/editor-protocol.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------- scaling ----------
test("fitScale: Fit shrinks wide frames only, 100% is always 1, bad input is safe", () => {
  assert.equal(fitScale(2000, 1280, "fit"), 1);
  assert.equal(fitScale(640, 1280, "fit"), 0.5);
  assert.equal(fitScale(640, 1280, "100"), 1);
  assert.equal(fitScale(0, 1280, "fit"), 1);
  assert.equal(fitScale(100, 1280, "fit"), MIN_SCALE);
  assert.equal(fitScale(800, 768, "fit"), 1);
  assert.equal(fitScale(800, 390, "fit"), 1);
  for (const d of Object.values(DEVICE_WIDTH)) for (let w = 200; w < 2400; w += 37) assert.ok(fitScale(w, d, "fit") <= 1 && fitScale(w, d, "fit") >= MIN_SCALE);
});

test("frameHeight: the scaled frame fills the available height, never below the minimum", () => {
  assert.equal(frameHeight(700, 0.5), 1400);
  assert.equal(frameHeight(700, 1), 700);
  assert.equal(frameHeight(100, 1), MIN_FRAME_HEIGHT);
  assert.equal(frameHeight(0, 1), MIN_FRAME_HEIGHT);
  for (const s of [0.2, 0.33, 0.62, 0.9, 1]) assert.ok(Math.abs(frameHeight(777, s) * s - 777) < 1.01);
});

test("toBox: document rect -> scaled frame box, scroll subtracted before scaling (exact at 1, 0.5, 0.6234)", () => {
  const r = { left: 40, top: 1000, width: 300, height: 120 };
  assert.deepEqual(toBox(r, 0, 1), { x: 40, y: 1000, w: 300, h: 120 });
  assert.deepEqual(toBox(r, 900, 1), { x: 40, y: 100, w: 300, h: 120 });
  assert.deepEqual(toBox(r, 900, 0.5), { x: 20, y: 50, w: 150, h: 60 });
  const b = toBox(r, 321, 0.6234);
  assert.ok(Math.abs(b.y - (1000 - 321) * 0.6234) < 1e-9 && Math.abs(b.w - 300 * 0.6234) < 1e-9);
  // the editor-space position of an element equals frame origin + scaled in-frame position: <= 1 px for every device and scale
  for (const s of [1, 0.75, 0.5, 0.31]) for (let y = 0; y < 5000; y += 611) {
    const box = toBox({ left: 17, top: 2345, width: 333, height: 77 }, y, s);
    assert.ok(Math.abs(box.y / s + y - 2345) < 1e-9);
  }
});

test("isVisible / sameBox / chipPlacement", () => {
  assert.ok(isVisible({ x: 0, y: 0, w: 10, h: 10 }, 100, 100));
  assert.ok(!isVisible({ x: 0, y: 120, w: 10, h: 10 }, 100, 100), "below the view");
  assert.ok(!isVisible({ x: 0, y: -50, w: 10, h: 40 }, 100, 100), "above the view");
  assert.ok(!isVisible({ x: 5, y: 5, w: 0, h: 10 }, 100, 100), "empty");
  assert.ok(sameBox({ x: 1, y: 2, w: 3, h: 4 }, { x: 1, y: 2, w: 3, h: 4 }) && !sameBox({ x: 1, y: 2, w: 3, h: 4 }, null));
  // above when there is room
  assert.deepEqual(chipPlacement({ x: 100, y: 200, w: 300, h: 80 }, 800, 600, 90), { x: 100, y: 200 - CHIP_HEIGHT });
  // flips below near the top
  const flipped = chipPlacement({ x: 100, y: 5, w: 300, h: 80 }, 800, 600, 90);
  assert.equal(flipped.y, 87);
  // clamped inside the frame horizontally
  assert.equal(chipPlacement({ x: 790, y: 200, w: 50, h: 50 }, 800, 600, 90).x, 800 - 90 - 2);
  assert.equal(chipPlacement({ x: -40, y: 200, w: 50, h: 50 }, 800, 600, 90).x, 2);
  // a box taller than the view: the chip is pinned to the top edge
  assert.equal(chipPlacement({ x: 0, y: -300, w: 100, h: 2000 }, 800, 600, 90).y, 4);
});

// ---------- overlay model ----------
const rects = (over: Partial<RectsPayload> = {}): RectsPayload => ({
  pageKey: "home",
  scrollY: 0,
  docHeight: 4000,
  viewport: { w: 1280, h: 800 },
  blocks: [
    { sectionKey: "hero", top: 0, left: 0, width: 1280, height: 600 },
    { sectionKey: "why-choose", top: 600, left: 0, width: 1280, height: 500 },
    { sectionKey: "faq", top: 3000, left: 0, width: 1280, height: 400 },
  ],
  locked: [{ locked: "products", top: 1100, left: 0, width: 1280, height: 700 }],
  field: null,
  ...over,
});

test("computeOverlay: section selection uses the block rect, field selection the field rect, both scaled", () => {
  const r = rects({ field: { sectionKey: "hero", field: "headline", top: 120, left: 80, width: 600, height: 90 } });
  const sec = computeOverlay(r, 0, 0.5, { kind: "section", key: "hero" }, null, 640, 400);
  assert.deepEqual(sec.selection, { x: 0, y: 0, w: 640, h: 300 });
  assert.equal(sec.selectionKind, "block");
  const fld = computeOverlay(r, 0, 0.5, { kind: "section", key: "hero", field: "headline" }, null, 640, 400);
  assert.deepEqual(fld.selection, { x: 40, y: 60, w: 300, h: 45 });
  assert.equal(fld.selectionKind, "field");
  // a stale field rect for ANOTHER field falls back to the block rect
  const other = computeOverlay(r, 0, 0.5, { kind: "section", key: "hero", field: "subheadline" }, null, 640, 400);
  assert.equal(other.selectionKind, "block");
});

test("computeOverlay: scroll moves boxes, off-screen boxes are dropped, locked regions and hover are reported", () => {
  const r = rects();
  const m = computeOverlay(r, 700, 1, { kind: "section", key: "hero" }, "why-choose", 1280, 800);
  assert.equal(m.selection, null, "hero is scrolled out of view");
  assert.deepEqual(m.hover, { x: 0, y: -100, w: 1280, h: 500 }, "hover on a partly visible block");
  assert.deepEqual(m.locked.map((l) => [l.kind, l.box.y]), [["products", 400]]);
  const far = computeOverlay(r, 0, 1, null, "faq", 1280, 800);
  assert.equal(far.hover, null, "faq starts below the view");
  // hovering the selected section itself adds nothing
  assert.equal(computeOverlay(r, 0, 1, { kind: "section", key: "hero" }, "hero", 1280, 800).hover, null);
  // hovering the selected section while a FIELD is selected still shows the section outline
  assert.ok(computeOverlay(rects({ field: { sectionKey: "hero", field: "headline", top: 10, left: 10, width: 100, height: 20 } }), 0, 1, { kind: "section", key: "hero", field: "headline" }, "hero", 1280, 800).hover);
  assert.deepEqual(computeOverlay(null, 0, 1, { kind: "section", key: "hero" }, "hero", 1280, 800), { selection: null, selectionKind: null, hover: null, locked: [] });
});

test("computeOverlay: locked selection and unknown keys", () => {
  const r = rects();
  const m = computeOverlay(r, 0, 1, { kind: "locked", locked: "products" }, null, 1280, 2000);
  assert.equal(m.selectionKind, "locked");
  assert.deepEqual(m.selection, { x: 0, y: 1100, w: 1280, h: 700 });
  assert.equal(computeOverlay(r, 0, 1, { kind: "section", key: "nope" }, "nope", 1280, 800).selection, null);
  assert.equal(computeOverlay(r, 0, 1, { kind: "locked", locked: "stats" }, null, 1280, 2000).selection, null);
});

test("neighbourSection: clamps at the ends, starts at the ends when nothing is selected", () => {
  const o = ["a", "b", "c"];
  assert.equal(neighbourSection(o, null, 1), "a");
  assert.equal(neighbourSection(o, null, -1), "c");
  assert.equal(neighbourSection(o, "a", -1), "a");
  assert.equal(neighbourSection(o, "c", 1), "c");
  assert.equal(neighbourSection(o, "b", 1), "c");
  assert.equal(neighbourSection(o, "zzz", 1), "a");
  assert.equal(neighbourSection([], "a", 1), null);
});

// ---------- state machine ----------
const run = (m: CanvasMachine, ...evs: CanvasEvent["t"][]) => evs.reduce((acc, t) => canvasReducer(acc, { t } as CanvasEvent), m);

test("state machine: waiting-session -> loading -> ready", () => {
  let m = initialMachine();
  assert.equal(m.phase, "waiting-session");
  m = run(m, "session-ok");
  assert.equal(m.phase, "loading");
  m = run(m, "connected");
  assert.deepEqual([m.phase, m.connected], ["loading", true]);
  m = run(m, "ready");
  assert.equal(m.phase, "ready");
  assert.equal(run(m, "timeout").phase, "ready", "a late timer never fails a ready canvas");
  assert.equal(run(m, "frame-error").phase, "ready");
});

test("state machine: failure paths and retry bump the attempt (new iframe, fresh token first)", () => {
  assert.equal(CANVAS_TIMEOUT_MS, 5000);
  const loading = run(initialMachine(), "session-ok");
  const failed = run(loading, "timeout");
  assert.equal(failed.phase, "failed");
  assert.equal(run(loading, "frame-error").phase, "failed");
  assert.equal(run(initialMachine(), "session-failed").phase, "failed");
  const again = run(failed, "retry");
  assert.deepEqual([again.phase, again.attempt, again.connected], ["waiting-session", 1, false]);
  assert.equal(run(again, "session-ok", "ready").phase, "ready");
  assert.equal(run(loading, "retry").phase, "loading", "retry only applies to a failed / offline canvas");
});

test("state machine: update-required and disabled are terminal; offline loads wait for the connection", () => {
  const ready = run(initialMachine(), "session-ok", "ready");
  const upd = run(ready, "update-required");
  assert.equal(upd.phase, "update-required");
  for (const e of ["session-ok", "ready", "timeout", "retry", "online", "offline", "connected", "frame-error"] as const) assert.equal(run(upd, e).phase, "update-required", e);
  assert.equal(run(initialMachine(), "update-required").phase, "update-required");
  const dis = run(initialMachine(), "session-disabled");
  assert.equal(dis.phase, "disabled");
  for (const e of ["session-ok", "retry", "online", "update-required"] as const) assert.equal(run(dis, e).phase, "disabled", e);
  // offline while loading: no point waiting; back online restarts the load
  const off = run(run(initialMachine(), "session-ok"), "offline");
  assert.equal(off.phase, "offline");
  const back = run(off, "online");
  assert.deepEqual([back.phase, back.attempt, back.online], ["waiting-session", 1, true]);
  // offline after ready: editing continues, the frame stays
  const stay = run(ready, "offline");
  assert.deepEqual([stay.phase, stay.online], ["ready", false]);
  assert.equal(run(stay, "online").phase, "ready");
  // a timeout while offline reads as offline, not as a broken preview
  assert.equal(run(initialMachine(false), "session-ok", "timeout").phase, "offline");
});

test("state machine: exhaustive event fuzz never leaves the phase set and terminal phases hold", () => {
  const evs: CanvasEvent["t"][] = ["session-ok", "session-disabled", "session-failed", "connected", "ready", "timeout", "frame-error", "update-required", "retry", "offline", "online"];
  const phases = new Set(["waiting-session", "loading", "ready", "failed", "update-required", "offline", "disabled"]);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let run1 = 0; run1 < 300; run1++) {
    let m = initialMachine();
    let terminal: string | null = null;
    for (let i = 0; i < 40; i++) {
      m = canvasReducer(m, { t: evs[Math.floor(rnd() * evs.length)] } as CanvasEvent);
      assert.ok(phases.has(m.phase));
      if (terminal) assert.equal(m.phase, terminal);
      if (m.phase === "update-required" || m.phase === "disabled") terminal = m.phase;
    }
  }
});

// ---------- labels ----------
test("selection labels: shop-owner words from the registry", () => {
  assert.equal(sectionLabel("home", "hero"), "Hero");
  assert.equal(sectionLabel("home", "unknown-thing"), "Unknown thing");
  assert.equal(fieldLabel("home", "hero", "headline").length > 0, true);
  assert.equal(fieldLabel("home", "hero", "primaryCtaLabel"), "Primary button label");
  assert.equal(fieldLabel("home", "why-choose", "list:cards:2:title"), "Cards, item 3: Title");
  assert.equal(fieldLabel("about", "story", "headline"), "Page title");
  assert.equal(firstFieldOf("home", "hero"), "headline");
  assert.equal(firstFieldOf("home", "nope"), null);
});

// ---------- selection levels in the store ----------
test("store: Page > Section > Field selection with announcements; Esc semantics are select(parent)", () => {
  const st = useEditorStore.getState();
  st.init({ bootKey: "t", pageKey: "home", device: "desktop", selection: null, doc: { order: ["hero", "why-choose", "faq"], hidden: [], fields: {} }, readOnly: false });
  const s = () => useEditorStore.getState();
  s().select("hero", "headline");
  assert.deepEqual([s().selection, s().field, s().lockedSel], ["hero", "headline", null]);
  s().select(s().selection); // Esc: field -> section
  assert.deepEqual([s().selection, s().field], ["hero", null]);
  s().select(null); // Esc: section -> page
  assert.deepEqual([s().selection, s().field], [null, null]);
  s().selectLocked("products");
  assert.deepEqual([s().selection, s().lockedSel], [null, "products"]);
  s().select("faq");
  assert.deepEqual([s().selection, s().lockedSel], ["faq", null], "choosing a section clears a locked selection");
  s().select(null, "headline");
  assert.equal(s().field, null, "a field never exists without a section");
  s().setHover("hero");
  assert.equal(s().hoverKey, "hero");
  const tick = s().refreshTick;
  s().requestCanvasRefresh();
  assert.equal(s().refreshTick, tick + 1);
});

// ---------- static: iframe attributes and messaging rules ----------
const canvasSrc = read("components/dashboard/editor/Canvas.tsx");
const iframeTag = /<iframe[\s\S]*?\/>/.exec(canvasSrc)?.[0] ?? "";

test("static: the iframe is a titled, sandboxed, same-origin, non-tabbable frame on the page's public path with ?__edit=1", () => {
  assert.ok(iframeTag, "an <iframe> exists in Canvas.tsx");
  assert.match(iframeTag, /title=\{t\("shell\.canvasLabel"\)\}/, "title is the 'Page preview' string");
  assert.match(iframeTag, /tabIndex=\{-1\}/, "the canvas box is the single tab stop, not the iframe");
  assert.match(iframeTag, /sandbox="allow-same-origin allow-scripts"/);
  assert.ok(!/allow-top-navigation|allow-popups|allow-forms|allow-modals|allow-downloads|allow-pointer-lock|allow-presentation/.test(canvasSrc), "no extra sandbox permission");
  assert.match(iframeTag, /referrerPolicy="same-origin"/);
  assert.match(iframeTag, /allow=""/, "no feature permissions");
  assert.match(canvasSrc, /pagePath\(pageKey\)\}\$\{readOnly \? "" : pageKey === "global" \? "\?__edit=1&__scope=global" : "\?__edit=1"\}/, "src = public path + ?__edit=1, always relative to the editor's own origin");
  assert.ok(!/https?:\/\//.test(iframeTag) && !/src=\{`?https?:/.test(canvasSrc), "never an absolute URL (it would break same-origin on custom domains)");
  assert.equal(read("lib/editor/strings.ts").match(/"shell\.canvasLabel": "([^"]+)"/)?.[1], "Page preview");
});

test("static: the overlay layer is in the editor document, above the iframe, and never takes the pointer", () => {
  const layer = /<div[^>]*data-testid="canvas-overlay"[^>]*>/.exec(canvasSrc)?.[0] ?? "";
  assert.match(layer, /pointer-events-none/);
  assert.match(layer, /aria-hidden="true"/);
  assert.match(layer, /--ed-z-overlay/);
  assert.ok(canvasSrc.indexOf("<iframe") < canvasSrc.indexOf('data-testid="canvas-overlay"'), "overlay is rendered after (above) the iframe");
});

test("static: the rects handler writes a ref and schedules a frame; it never sets React state", () => {
  const block = /case "rects":([\s\S]*?)break;/.exec(canvasSrc)?.[1] ?? "";
  assert.ok(block.includes("rectsRef.current"));
  assert.ok(block.includes("schedule()"));
  assert.ok(!/set[A-Z]\w*\(|dispatch\(|useState/.test(block), "no state write per rects message");
  const paintFn = /const paint = useCallback\(([\s\S]*?)\n  \}, \[\]\);/.exec(canvasSrc)?.[1] ?? "";
  assert.ok(paintFn.length > 500 && /style\.transform/.test(paintFn) && !/setState|dispatch\(|\.setHover|\.select\(/.test(paintFn), "paint only writes styles");
  assert.ok(/requestAnimationFrame\(paint\)/.test(canvasSrc) && /if \(!raf\.current\)/.test(canvasSrc), "one rAF at a time");
});

test("static: no wildcard postMessage anywhere in the editor / bridge code, and no message is evaluated", () => {
  const dirs = ["components/dashboard/editor", "lib/editor", "lib/cms", "components/storefront/edit"];
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(join(ROOT, d))) {
      const p = join(d, n);
      if (statSync(join(ROOT, p)).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(n)) files.push(p);
    }
  };
  dirs.forEach(walk);
  assert.ok(files.length > 20);
  for (const f of files) {
    const text = read(f);
    assert.ok(!/postMessage\([^)]*["']\*["']\s*\)/.test(text), `${f}: wildcard targetOrigin`);
    assert.ok(!/\beval\(|new Function\(|innerHTML\s*=|dangerouslySetInnerHTML/.test(text) || /app\/\(editor\)/.test(f), `${f}: evaluates or injects markup`);
  }
});

test("static: Canvas.tsx animates only opacity / transform and respects reduced motion", () => {
  assert.ok(!/transition-(all|colors|shadow)/.test(canvasSrc));
  for (const line of canvasSrc.split(/\r?\n/)) if (/\btransition-(opacity|transform)\b/.test(line)) assert.ok(/motion-reduce:/.test(line), line.trim());
  assert.match(canvasSrc, /prefers-reduced-motion: reduce/, "the WAAPI fade checks the media query");
  assert.ok(!/willChange|will-change/.test(canvasSrc));
});

test("static: the in-frame overlay hides itself once the editor says init (single overlay owner)", () => {
  const core = read("lib/cms/editor-bridge-core.ts");
  assert.match(core, /case "init":\s*ownOverlay = false;\s*layer\.style\.display = "none";/);
  assert.match(core, /if \(!ownOverlay\) return;/);
});

test("static: the Pages tab lists the wired editable pages plus the tenant custom pages", () => {
  const src = read("lib/editor/load-editor-page.ts");
  assert.match(src, /pages: EDIT_MODE_PAGES\.map/);
  assert.match(src, /includes\(v\) \? v : "home"/);
  assert.match(src, /\.concat\(custom\.pages\.map/, "custom pages are appended to the wired pages");
  assert.match(src, /custom: true/);
});

// ---------- scroll: the bridge's diff skip must see scrollY; the overlay must use scroll-adjusted coordinates ----------
import { sameJson } from "../../lib/cms/editor-bridge-logic.ts";
test("a rects payload that differs only in scrollY is NOT skipped by the bridge, and moves the overlay", () => {
  const a = rects({ scrollY: 0 });
  const b = rects({ scrollY: 120 });
  assert.equal(sameJson(a, a), true);
  assert.equal(sameJson(a, b), false, "scrollY-only change must be re-sent");
  const sel = { kind: "section", key: "hero" } as const;
  const y0 = computeOverlay(a, 0, 0.5, sel, null, 640, 400).selection!.y;
  const y1 = computeOverlay(b, b.scrollY, 0.5, sel, null, 640, 400).selection!.y;
  assert.equal(y0 - y1, 60, "scrolling 120 px moves a 0.5-scaled overlay up 60 px");
  // fully scrolled out: no overlay (hidden, never a stale position)
  assert.equal(computeOverlay(a, 700, 0.5, sel, null, 640, 400).selection, null);
});
