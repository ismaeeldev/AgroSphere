// Module 17 step 4 (17.3 postMessage protocol, 17.17 section 9.3): strict, versioned, extensible zod protocol + pure bridge logic + editor-side host
// (fake window pair) + static security scans. No server, no DB, no browser (the browser journey is tests/module17-editor/fr-m17-editor-bridge-live.test.mts).
import { EDIT_MODE_PAGES } from "../../lib/cms/edit-attrs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  PROTOCOL_VERSION, MAX_MESSAGE_BYTES, BRIDGE_TO_EDITOR_TYPES, EDITOR_TO_BRIDGE_TYPES, parseBridgeMessage, parseEditorMessage, isPlainData,
  isKnownFieldName, isValidThemeVar, envelope, type RectsPayload,
} from "../../lib/cms/editor-protocol";
import { unionRects, sameJson, createBatcher, RefreshThrottle, FloodGuard, BRIDGE_INBOUND_LIMITS, EDITOR_INBOUND_LIMITS } from "../../lib/cms/editor-bridge-logic";
import { CanvasBridgeHost, type CanvasHostState } from "../../lib/editor/canvas-bridge";
import { buildCspHeader } from "../../lib/csp";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const env = (type: string, payload: unknown, extra: Record<string, unknown> = {}) => ({ v: 1, id: "t1", type, payload, ...extra });

const validBridge: Record<string, unknown> = {
  hello: { protocolVersion: 1, buildId: "dev", pageKey: "home" },
  ready: { pageKey: "home" },
  rects: { pageKey: "home", scrollY: 10, docHeight: 3000, viewport: { w: 1280, h: 800 }, blocks: [{ sectionKey: "hero", top: 0, left: 0, width: 1280, height: 600 }], locked: [{ locked: "products", top: 600, left: 0, width: 1280, height: 400 }], field: { sectionKey: "hero", field: "headline", top: 100, left: 20, width: 400, height: 60 } },
  hover: { sectionKey: "hero", field: "eyebrow" },
  select: { pageKey: "home", sectionKey: "why-choose", field: "list:items:2:title" },
  "text-edit": { sectionKey: "hero", field: "headline", value: "Hello <b>x</b>" },
  "edit-commit": { sectionKey: "hero", field: "headline", value: "Hello" },
  "edit-start": { sectionKey: "hero", field: "headline", max: 80 },
  "edit-cancel": { sectionKey: "hero", field: "headline" },
  "list-item-focus": { sectionKey: "why-choose", listName: "items", index: 2 },
  "navigate-request": { href: "/products?x=1", kind: "link" },
  scroll: { y: 120 },
  "measure-result": { sectionKey: "hero", width: 1280, height: 600 },
  error: { code: "internal" },
};
const validEditor: Record<string, unknown> = {
  init: { device: "desktop", selection: { sectionKey: "hero", field: "headline" }, readonly: false },
  "set-device": { width: 390 },
  select: { sectionKey: "hero", field: "headline" },
  "scroll-to": { sectionKey: "hero" },
  highlight: { sectionKey: null },
  "set-readonly": { readonly: true },
  refresh: {},
  "list-item-focus": { sectionKey: "why-choose", listName: "items", index: 0 },
  "measure-request": { sectionKey: "hero" },
  "apply-theme": { vars: { "--primary": "#16a34a", "--radius": "1rem" } },
  "apply-patch": { sectionKey: "hero", field: "headline", value: "New" },
  "edit-begin": { sectionKey: "hero", field: "headline" },
  "edit-markdown": { format: "bold" },
  "set-error-fields": { fields: [{ sectionKey: "hero", field: "headline" }] },
};

describe("protocol: every message type has a valid sample and the unions are complete", () => {
  it("bridge -> editor", () => {
    assert.deepEqual([...BRIDGE_TO_EDITOR_TYPES].sort(), Object.keys(validBridge).sort());
    for (const [t, p] of Object.entries(validBridge)) assert.ok(parseBridgeMessage(env(t, p)).ok, `valid ${t}`);
  });
  it("editor -> bridge", () => {
    assert.deepEqual([...EDITOR_TO_BRIDGE_TYPES].sort(), Object.keys(validEditor).sort());
    for (const [t, p] of Object.entries(validEditor)) assert.ok(parseEditorMessage(env(t, p)).ok, `valid ${t}`);
  });
  it("directions are separate: a canvas-only type is rejected by the canvas parser and vice versa", () => {
    assert.equal(parseEditorMessage(env("hello", validBridge.hello)).ok, false);
    assert.equal(parseEditorMessage(env("rects", validBridge.rects)).ok, false);
    assert.equal(parseBridgeMessage(env("init", validEditor.init)).ok, false);
    assert.equal(parseBridgeMessage(env("apply-theme", validEditor["apply-theme"])).ok, false);
  });
  it("envelope() output validates", () => {
    assert.ok(parseBridgeMessage(envelope("ready", { pageKey: "about" })).ok);
    assert.ok(parseEditorMessage(envelope("refresh", {})).ok);
  });
  it("rects for 30 blocks stay under 4 KB (17.0 budget)", () => {
    const blocks = Array.from({ length: 30 }, (_, i) => ({ sectionKey: `block-${i}`, top: 1000 * i, left: 0, width: 1280, height: 900 }));
    const m = env("rects", { ...(validBridge.rects as object), blocks, locked: [], field: null });
    assert.ok(parseBridgeMessage(m).ok);
    assert.ok(JSON.stringify(m).length <= 4096, `size ${JSON.stringify(m).length}`);
  });
});

const hostile: Array<[string, unknown, string]> = [
  ["null", null, "not-object"], ["string", "hello", "not-object"], ["array", [1], "not-object"], ["number", 5, "not-object"],
  ["empty object", {}, "invalid"],
  ["unknown envelope key", env("ready", { pageKey: "home" }, { extra: 1 }), "invalid"],
  ["unknown payload key", env("ready", { pageKey: "home", x: 1 }), "invalid"],
  ["missing payload", { v: 1, id: "a", type: "ready" }, "invalid"],
  ["unknown type", env("rm-rf", {}), "invalid"],
  ["type not a string", env("ready", { pageKey: "home" }, { type: 5 }), "invalid"],
  ["bad id chars", { ...env("ready", { pageKey: "home" }), id: "a b<" }, "invalid"],
  ["id too long", { ...env("ready", { pageKey: "home" }), id: "a".repeat(65) }, "invalid"],
  ["version 2", env("ready", { pageKey: "home" }, { v: 2 }), "version"],
  ["version 0", env("ready", { pageKey: "home" }, { v: 0 }), "version"],
  ["version string", env("ready", { pageKey: "home" }, { v: "1" }), "invalid"],
  ["unknown pageKey", env("ready", { pageKey: "custom:evil" }), "invalid"],
  ["key uppercase", env("hover", { sectionKey: "Hero" }), "invalid"],
  ["key 65 chars", env("hover", { sectionKey: "a".repeat(65) }), "invalid"],
  ["key with space/quote", env("hover", { sectionKey: 'a"] , [x' }), "invalid"],
  ["key constructor", env("hover", { sectionKey: "constructor" }), "invalid"],
  ["key empty", env("hover", { sectionKey: "" }), "invalid"],
  ["unknown field", env("hover", { sectionKey: "hero", field: "innerHTML" }), "invalid"],
  ["field __proto__", env("hover", { sectionKey: "hero", field: "__proto__" }), "invalid"],
  ["list field unknown list", env("select", { pageKey: "home", sectionKey: "hero", field: "list:nope:0:title" }), "invalid"],
  ["list field unknown sub-field", env("select", { pageKey: "home", sectionKey: "hero", field: "list:items:0:nope" }), "invalid"],
  ["list field 3-digit index", env("select", { pageKey: "home", sectionKey: "hero", field: "list:items:100:title" }), "invalid"],
  ["select neither section nor locked", env("select", { pageKey: "home" }), "invalid"],
  ["select both section and locked", env("select", { pageKey: "home", sectionKey: "hero", locked: "products" }), "invalid"],
  ["select field without section", env("select", { pageKey: "home", locked: "products", field: "headline" }), "invalid"],
  ["unknown locked kind", env("select", { pageKey: "home", locked: "checkout" }), "invalid"],
  ["list index 100", env("list-item-focus", { sectionKey: "hero", listName: "items", index: 100 }), "invalid"],
  ["list index negative", env("list-item-focus", { sectionKey: "hero", listName: "items", index: -1 }), "invalid"],
  ["list index float", env("list-item-focus", { sectionKey: "hero", listName: "items", index: 1.5 }), "invalid"],
  ["list name unknown", env("list-item-focus", { sectionKey: "hero", listName: "__proto__", index: 0 }), "invalid"],
  ["rect NaN", env("rects", { ...(validBridge.rects as object), scrollY: Number.NaN }), "unsafe"],
  ["rect float", env("rects", { ...(validBridge.rects as object), scrollY: 1.5 }), "invalid"],
  ["rect negative height", env("rects", { ...(validBridge.rects as object), docHeight: -1 }), "invalid"],
  ["href control chars", env("navigate-request", { href: "/a\nb", kind: "link" }), "invalid"],
  ["href too long", env("navigate-request", { href: "/" + "a".repeat(2048), kind: "link" }), "invalid"],
  ["navigate kind", env("navigate-request", { href: "/a", kind: "script" }), "invalid"],
  ["text value > 20000", env("text-edit", { sectionKey: "hero", field: "headline", value: "x".repeat(20001) }), "invalid"],
  ["text value not string", env("text-edit", { sectionKey: "hero", field: "headline", value: { toString: 1 } }), "invalid"],
  ["error code unknown", env("error", { code: "boom" }), "invalid"],
];
const hostileEditor: Array<[string, unknown, string]> = [
  ["theme unknown token", env("apply-theme", { vars: { "--evil": "#112233" } }), "invalid"],
  ["theme injection", env("apply-theme", { vars: { "--primary": "red;background:url(//evil)" } }), "invalid"],
  ["theme uppercase hex", env("apply-theme", { vars: { "--primary": "#AABBCC" } }), "invalid"],
  ["theme short hex", env("apply-theme", { vars: { "--primary": "#fff" } }), "invalid"],
  ["theme url()", env("apply-theme", { vars: { "--primary": "url(x)" } }), "invalid"],
  ["theme length on color token", env("apply-theme", { vars: { "--primary": "4px" } }), "invalid"],
  ["theme color on length token", env("apply-theme", { vars: { "--radius": "#112233" } }), "invalid"],
  ["theme calc", env("apply-theme", { vars: { "--radius": "calc(1px+1px)" } }), "invalid"],
  ["theme empty vars", env("apply-theme", { vars: {} }), "invalid"],
  ["theme __proto__ token", env("apply-theme", JSON.parse('{"vars":{"__proto__":"#112233"}}')), "unsafe"],
  ["device unknown", env("init", { device: "watch", selection: null, readonly: false }), "invalid"],
  ["width too small", env("set-device", { width: 10 }), "invalid"],
  ["width float", env("set-device", { width: 390.5 }), "invalid"],
  ["refresh with payload", env("refresh", { force: true }), "invalid"],
];

describe("protocol: rejection matrix", () => {
  for (const [name, data, reason] of hostile) {
    it(`canvas->editor rejects ${name}`, () => {
      const r = parseBridgeMessage(data);
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.reason, reason);
    });
  }
  for (const [name, data, reason] of hostileEditor) {
    it(`editor->canvas rejects ${name}`, () => {
      const r = parseEditorMessage(data);
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.reason, reason);
    });
  }
  it("JSON.parse'd __proto__ keys are rejected at envelope, payload and nested level", () => {
    for (const j of ['{"v":1,"id":"a","type":"ready","payload":{"pageKey":"home"},"__proto__":{"x":1}}', '{"v":1,"id":"a","type":"ready","payload":{"pageKey":"home","__proto__":{"x":1}}}', '{"v":1,"id":"a","type":"rects","payload":{"pageKey":"home","blocks":[{"__proto__":1}]}}', '{"v":1,"id":"a","type":"hover","payload":{"sectionKey":"hero","constructor":{"prototype":{}}}}']) {
      assert.equal(parseBridgeMessage(JSON.parse(j)).ok, false, j);
    }
    assert.equal(({} as Record<string, unknown>).x, undefined, "Object.prototype not polluted");
  });
  it("non-plain data is refused: class instances, Map, Date, functions, getters, symbols, cycles, deep nesting", () => {
    class Evil { v = 1; id = "a"; type = "ready"; payload = { pageKey: "home" }; }
    assert.equal(parseBridgeMessage(new Evil()).ok, false);
    assert.equal(parseBridgeMessage(new Map()).ok, false);
    assert.equal(parseBridgeMessage(env("ready", { pageKey: "home", when: new Date() })).ok, false);
    assert.equal(parseBridgeMessage(env("ready", { pageKey: () => "home" })).ok, false);
    const getter = { v: 1, id: "a", type: "ready", get payload() { throw new Error("evaluated!"); } };
    assert.equal(parseBridgeMessage(getter).ok, false);
    assert.equal(parseBridgeMessage({ ...env("ready", { pageKey: "home" }), [Symbol("s")]: 1 }).ok, false);
    const cyc: Record<string, unknown> = { v: 1, id: "a", type: "ready", payload: { pageKey: "home" } };
    (cyc.payload as Record<string, unknown>).self = cyc;
    assert.equal(parseBridgeMessage(cyc).ok, false);
    let deep: unknown = "x";
    for (let i = 0; i < 20; i++) deep = { a: deep };
    assert.equal(parseBridgeMessage(env("ready", deep)).ok, false);
    assert.equal(parseBridgeMessage(Object.create({ v: 1 })).ok, false);
  });
  it("oversized: > 64 KB overall and > 8 KB rects are 'too-large'", () => {
    const big = env("text-edit", { sectionKey: "hero", field: "headline", value: "x".repeat(20000) });
    assert.equal(parseBridgeMessage(big).ok, true, "20 KB value is within the cap");
    const many = env("rects", { ...(validBridge.rects as object), blocks: Array.from({ length: 60 }, (_, i) => ({ sectionKey: `very-long-section-key-padding-padding-padding-padding-pad-${i}`, top: 100000 + i, left: 100000, width: 1000000, height: 1000000 })) });
    const r = parseBridgeMessage(many);
    assert.ok(!r.ok && r.reason === "too-large", JSON.stringify(r).slice(0, 80));
    const huge = env("ready", { pageKey: "home" }, { pad: "y".repeat(MAX_MESSAGE_BYTES + 10) });
    const r2 = parseBridgeMessage(huge);
    assert.ok(!r2.ok && r2.reason === "too-large");
    const r3 = parseBridgeMessage(env("rects", { ...(validBridge.rects as object), blocks: Array.from({ length: 61 }, () => ({ sectionKey: "a", top: 0, left: 0, width: 1, height: 1 })) }));
    assert.equal(r3.ok, false);
  });
  it("closed helper sets", () => {
    assert.ok(isKnownFieldName("headline") && isKnownFieldName("list:items:0:title") && isKnownFieldName("eyebrow"));
    assert.ok(!isKnownFieldName("toString") && !isKnownFieldName("constructor") && !isKnownFieldName("list:items:x:title"));
    assert.ok(isValidThemeVar("--accent", "#00ff7f") && isValidThemeVar("--radius", "12px") && isValidThemeVar("--radius", "1rem"));
    assert.ok(!isValidThemeVar("--accent", "#00FF7F") && !isValidThemeVar("--radius", "1em") && !isValidThemeVar("color", "#00ff7f"));
    assert.ok(isPlainData({ a: [1, "x", null, true] }) && !isPlainData({ a: undefined }));
  });
});

// deterministic PRNG so a failure is reproducible
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
describe("protocol: fuzz (seeded, 4000 cases per direction)", () => {
  const r = rng(17);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const junkStr = () => pick(["", "__proto__", "constructor", "hero", "a".repeat(100), "<script>alert(1)</script>", "../../etc", "\u0000", "list:items:0:title", "#ffffff", "javascript:alert(1)", "x", "Hero", "x y"]);
  function junk(depth = 0): unknown {
    const k = Math.floor(r() * (depth > 3 ? 6 : 9));
    switch (k) {
      case 0: return null;
      case 1: return Math.floor(r() * 3000) - 1000;
      case 2: return r() < 0.5;
      case 3: return junkStr();
      case 4: return r() * 1e9;
      case 5: return undefined;
      case 6: return Array.from({ length: Math.floor(r() * 4) }, () => junk(depth + 1));
      default: { const o: Record<string, unknown> = {}; for (let i = 0; i < Math.floor(r() * 5); i++) o[junkStr()] = junk(depth + 1); return o; }
    }
  }
  function mutate(v: unknown, depth = 0): unknown {
    if (v === null || typeof v !== "object") return r() < 0.3 ? junk(3) : v;
    if (Array.isArray(v)) return v.map((x) => (r() < 0.3 ? mutate(x, depth + 1) : x));
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) { if (r() < 0.08) continue; o[k] = r() < 0.3 ? mutate(x, depth + 1) : x; }
    if (r() < 0.2) o[junkStr()] = junk(3);
    return o;
  }
  for (const [dir, parse, samples] of [["canvas->editor", parseBridgeMessage, validBridge], ["editor->canvas", parseEditorMessage, validEditor]] as const) {
    it(dir, () => {
      let accepted = 0;
      const types = Object.keys(samples);
      for (let i = 0; i < 4000; i++) {
        const t = pick(types);
        const data = r() < 0.4 ? junk() : mutate(env(t, samples[t]));
        assert.doesNotThrow(() => parse(data));
        const res = parse(data);
        if (res.ok) {
          accepted++;
          assert.ok(isPlainData(data));
          assert.equal(res.msg.v, PROTOCOL_VERSION);
          assert.ok(/^[A-Za-z0-9_-]{1,64}$/.test(res.msg.id));
          const s = JSON.stringify(res.msg);
          assert.ok(!/"(__proto__|constructor|prototype)":/.test(s), s.slice(0, 100));
          for (const m of s.matchAll(/"sectionKey":"([^"]*)"/g)) assert.ok(/^[a-z0-9-]{1,64}$/.test(m[1]));
        }
      }
      assert.ok(accepted < 4000, "some mutated messages are valid, but not all");
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
    });
  }
});

describe("bridge logic (pure)", () => {
  it("unionRects ignores zero-size / non-finite and unions the rest", () => {
    assert.equal(unionRects([]), null);
    assert.equal(unionRects([{ top: 0, left: 0, width: 0, height: 10 }, { top: 0, left: 0, width: Number.NaN, height: 5 }]), null);
    assert.deepEqual(unionRects([{ top: 10, left: 5, width: 100, height: 20 }, { top: 40, left: 0, width: 50, height: 60 }, { top: 0, left: 0, width: 0, height: 0 }]), { top: 10, left: 0, width: 105, height: 90 });
  });
  it("sameJson skips identical rects payloads and detects any change", () => {
    const a: RectsPayload = { pageKey: "home", scrollY: 0, docHeight: 100, viewport: { w: 1, h: 2 }, blocks: [{ sectionKey: "hero", top: 0, left: 0, width: 10, height: 10 }], locked: [], field: null };
    const b = JSON.parse(JSON.stringify(a)) as RectsPayload;
    assert.ok(sameJson(a, b));
    b.blocks[0].height = 11;
    assert.ok(!sameJson(a, b));
    assert.ok(!sameJson({ a: 1 }, { a: 1, b: 2 }) && !sameJson([1], [1, 2]) && !sameJson({ a: [] }, { a: {} }));
  });
  it("batcher: many schedule() calls in one frame = one run; min interval respected with a trailing run; no work without schedule()", () => {
    let t = 0; const frames: Array<() => void> = []; const timers: Array<{ at: number; cb: () => void }> = [];
    let runs = 0;
    const b = createBatcher(() => { runs++; }, { raf: (cb) => frames.push(cb), now: () => t, setTimer: (cb, ms) => timers.push({ at: t + ms, cb }) }, 100);
    for (let i = 0; i < 500; i++) b.schedule();
    assert.equal(frames.length, 1);
    frames.shift()!(); assert.equal(runs, 1);
    t = 16; b.schedule(); frames.shift()!(); // inside the 100 ms window: deferred
    assert.equal(runs, 1); assert.equal(timers.length, 1); assert.equal(timers[0].at, 100);
    t = 100; timers.shift()!.cb(); frames.shift()!(); assert.equal(runs, 2, "trailing run delivered");
    assert.equal(frames.length + timers.length, 0, "idle when nothing scheduled: no polling");
  });
  it("RefreshThrottle: 1 per 3 s, one coalesced trailing run", () => {
    const th = new RefreshThrottle(3000);
    assert.equal(th.decide(0), 0);
    assert.equal(th.decide(1000), 2000);
    assert.equal(th.decide(1100), -1); assert.equal(th.decide(1200), -1);
    th.fired(3000);
    assert.equal(th.decide(3500), 2500);
    th.fired(6000); assert.equal(th.decide(9001), 0);
  });
  it("FloodGuard counts drops per type, windows reset, unknown types use the fallback", () => {
    const g = new FloodGuard({ rects: { max: 3, windowMs: 1000 } }, { max: 2, windowMs: 1000 });
    const ok = [0, 1, 2, 3, 4].map((i) => g.allow("rects", i));
    assert.deepEqual(ok, [true, true, true, false, false]);
    assert.equal(g.dropped.rects, 2);
    assert.equal(g.allow("rects", 1000), true);
    assert.deepEqual([g.allow("zzz", 0), g.allow("zzz", 1), g.allow("zzz", 2)], [true, true, false]);
    assert.equal(g.allow("__proto__", 0), true);
    assert.equal(g.totalDropped, 3);
    assert.ok(EDITOR_INBOUND_LIMITS.rects.max <= 12 && BRIDGE_INBOUND_LIMITS.refresh.max <= 5);
  });
});

// ---- editor-side host with a fake window pair -------------------------------------------------------------------------------------------------
function harness(over: { isKnownSection?: (k: string) => boolean } = {}) {
  const listeners = new Set<(e: MessageEvent) => void>();
  const posted: Array<{ msg: any; target: string }> = [];
  const frame = { postMessage: (msg: unknown, target: string) => { posted.push({ msg, target }); } } as unknown as Window;
  const other = {} as Window;
  const win = { location: { origin: "https://t.example.test" }, addEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.add(l), removeEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.delete(l) } as unknown as Window;
  const got: any[] = []; const states: CanvasHostState[] = [];
  let clock = 0;
  const host = new CanvasBridgeHost({ win, getFrameWindow: () => frame, pageKey: "home", buildId: "b1", isKnownSection: over.isKnownSection, onMessage: (m) => got.push(m), onState: (s) => states.push(s), now: () => clock });
  host.start();
  const fire = (data: unknown, source: Window | null = frame, origin = "https://t.example.test") => { for (const l of [...listeners]) l({ data, source, origin } as MessageEvent); };
  return { host, fire, frame, other, got, states, posted, listeners, tick: (ms: number) => { clock += ms; } };
}
const helloMsg = (over: Record<string, unknown> = {}) => envelope("hello", { protocolVersion: 1, buildId: "b1", pageKey: "home", ...over });

describe("editor host (fake window pair)", () => {
  it("handshake: hello -> connected, ready -> ready; messages flow", () => {
    const h = harness();
    h.fire(helloMsg()); assert.equal(h.host.state.status, "connected");
    h.fire(envelope("ready", { pageKey: "home" })); assert.equal(h.host.state.status, "ready");
    h.fire(envelope("select", { pageKey: "home", sectionKey: "hero", field: "headline" }));
    assert.equal(h.got.map((m) => m.type).join(), "hello,ready,select");
  });
  it("ignores wrong source (another window, null) and wrong origin, counting them", () => {
    const h = harness();
    h.fire(helloMsg(), h.other); h.fire(helloMsg(), null); h.fire(helloMsg(), h.frame, "https://evil.example.test"); h.fire(helloMsg(), h.frame, "null");
    assert.equal(h.host.stats.foreign, 4); assert.equal(h.got.length, 0); assert.equal(h.host.state.status, "connecting");
  });
  it("build skew => update-required (build); protocol skew => update-required (protocol); then everything is dropped and sends are blocked", () => {
    const a = harness(); a.fire(helloMsg({ buildId: "b2" }));
    assert.deepEqual(a.host.state, { status: "update-required", reason: "build", canvasBuildId: "b2" });
    a.fire(envelope("select", { pageKey: "home", sectionKey: "hero" })); assert.equal(a.got.length, 0);
    assert.equal(a.host.send("refresh", {}), false); assert.equal(a.posted.length, 0);
    const b = harness(); b.fire({ v: 2, id: "x", type: "hello", payload: { protocolVersion: 2 } });
    assert.equal(b.host.state.status === "update-required" && b.host.state.reason, "protocol");
    const c = harness(); c.fire(helloMsg({ protocolVersion: 2 })); // fails the literal: invalid, not connected
    assert.notEqual(c.host.state.status, "connected");
  });
  it("selects for a foreign page or an unknown section are ignored; messages before hello are ignored", () => {
    const h = harness({ isKnownSection: (k) => k === "hero" });
    h.fire(envelope("select", { pageKey: "home", sectionKey: "hero" })); assert.equal(h.got.length, 0, "no handshake yet");
    h.fire(helloMsg());
    h.fire(envelope("select", { pageKey: "about", sectionKey: "hero" }));
    h.fire(envelope("select", { pageKey: "home", sectionKey: "ghost" }));
    h.fire(envelope("hover", { sectionKey: "ghost" }));
    h.fire(envelope("select", { pageKey: "home", sectionKey: "hero" }));
    h.fire(envelope("select", { pageKey: "home", locked: "products" }));
    assert.equal(h.got.filter((m) => m.type !== "hello").length, 2);
    assert.equal(h.host.stats.unknown, 4);
  });
  it("crafted payloads: __proto__, huge, malformed, wrong version => invalid counter, no crash, no state change", () => {
    const h = harness(); h.fire(helloMsg());
    const before = h.host.state;
    h.fire(JSON.parse('{"v":1,"id":"a","type":"select","payload":{"pageKey":"home","sectionKey":"hero","__proto__":{"x":1}}}'));
    h.fire(env("text-edit", { sectionKey: "hero", field: "headline", value: "x".repeat(MAX_MESSAGE_BYTES) }));
    h.fire("string"); h.fire(null); h.fire(undefined); h.fire(42); h.fire(new Map());
    assert.equal(h.host.stats.invalid, 7); assert.equal(h.got.length, 1); assert.deepEqual(h.host.state, before);
  });
  it("flood: 5000 hovers and 500 rects within one window are bounded by the drop counters", () => {
    const h = harness(); h.fire(helloMsg());
    for (let i = 0; i < 5000; i++) h.fire(envelope("hover", { sectionKey: "hero" }));
    for (let i = 0; i < 500; i++) h.fire(envelope("rects", { pageKey: "home", scrollY: i, docHeight: 1000, viewport: { w: 1, h: 1 }, blocks: [], locked: [], field: null }));
    assert.equal(h.got.filter((m) => m.type === "hover").length, EDITOR_INBOUND_LIMITS.hover.max);
    assert.equal(h.got.filter((m) => m.type === "rects").length, EDITOR_INBOUND_LIMITS.rects.max);
    assert.equal(h.host.stats.dropped, 5000 - EDITOR_INBOUND_LIMITS.hover.max + 500 - EDITOR_INBOUND_LIMITS.rects.max);
    h.tick(1001); h.fire(envelope("hover", { sectionKey: "hero" }));
    assert.equal(h.got.filter((m) => m.type === "hover").length, EDITOR_INBOUND_LIMITS.hover.max + 1, "window reset: no unbounded queue, normal service resumes");
  });
  it("send(): validated, own-origin target (never '*'), refuses invalid payloads", () => {
    const h = harness();
    assert.equal(h.host.send("set-device", { width: 768 }), true);
    assert.equal(h.posted[0].target, "https://t.example.test"); assert.notEqual(h.posted[0].target, "*");
    assert.equal(h.posted[0].msg.v, 1);
    assert.equal(h.host.send("set-device", { width: 5 } as never), false);
    assert.equal(h.host.send("apply-theme", { vars: { "--primary": "red" } }), false);
    assert.equal(h.posted.length, 1);
  });
  it("stop() removes the listener", () => {
    const h = harness(); h.host.stop(); assert.equal(h.listeners.size, 0);
  });
});

describe("static security scans", () => {
  const bridgeFiles = ["lib/cms/editor-bridge-core.ts", "lib/cms/editor-bridge-logic.ts", "lib/cms/editor-protocol.ts", "lib/editor/canvas-bridge.ts", "components/storefront/edit/EditModeBridge.tsx", "components/storefront/edit/EditModeBridgeLoader.tsx", "components/dashboard/editor/useCanvasBridge.ts"];
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  it("no innerHTML / outerHTML / insertAdjacentHTML / document.write / eval / new Function / dangerouslySetInnerHTML / string timers", () => {
    for (const f of bridgeFiles) {
      const s = strip(read(f));
      for (const re of [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new\s+Function\b/, /dangerouslySetInnerHTML/, /set(Timeout|Interval)\s*\(\s*["'`]/, /\.srcdoc\b/, /createContextualFragment/, /DOMParser/, /<style/i, /\bcreateElement\(\s*["']script/]) assert.ok(!re.test(s), `${f} matches ${re}`);
    }
  });
  it("no wildcard targetOrigin and every postMessage names an origin", () => {
    for (const f of bridgeFiles) {
      const s = strip(read(f));
      assert.ok(!/postMessage\([^)]*["'`]\*["'`]/.test(s), `${f}: wildcard targetOrigin`);
      for (const m of s.matchAll(/\.postMessage\(([^;]*)\)/g)) assert.ok(/origin/i.test(m[1]), `${f}: postMessage without origin: ${m[0]}`);
    }
  });
  it("the canvas bridge checks event.source === parent and event.origin before parsing, and intercepts in the capture phase", () => {
    const s = read("lib/cms/editor-bridge-core.ts");
    assert.match(s, /event\.source !== parent \|\| event\.origin !== origin/);
    assert.ok(s.indexOf("event.source !== parent") < s.indexOf("parseEditorMessage(event.data)"));
    assert.match(s, /addEventListener\(t, onClick, true\)"?/); assert.match(s, /addEventListener\("submit", onSubmit, true\)/);
    assert.match(s, /stopImmediatePropagation/); assert.match(s, /new URL\(/);
    assert.match(s, /textContent/);
    const h = read("lib/editor/canvas-bridge.ts");
    assert.ok(h.indexOf("e.source !== frame") >= 0 && h.indexOf("e.source !== frame") < h.indexOf("parseBridgeMessage(e.data)"));
    assert.match(h, /e\.origin !== this\.o\.win\.location\.origin/);
  });
  it("only Home, About and the 17.10 wired pages (through TemplateShell) render the bridge, only behind `editMode &&`; the core is reachable only through a dynamic import", () => {
    const home = read("app/(storefront)/(home)/page.tsx"), about = read("app/(storefront)/our-story/page.tsx");
    assert.match(home, /\{editMode && <EditModeBridgeLoader pageKey="home"/); assert.match(about, /\{editMode && <EditModeBridgeLoader pageKey="about"/);
    const walk = (d: string): string[] => readdirSync(path.join(root, d)).flatMap((n) => { const rel = `${d}/${n}`; return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : /\.(tsx?|mts)$/.test(n) ? [rel] : []; });
    const importers = [...walk("app/(storefront)"), ...walk("components/storefront"), ...walk("components/shared"), ...walk("lib/storefront")].filter((f) => /editor-bridge|editor-protocol|EditModeBridge/.test(read(f)));
    assert.deepEqual(importers.sort(), ["app/(storefront)/(home)/page.tsx", "app/(storefront)/not-found.tsx", "app/(storefront)/our-story/page.tsx", "app/(storefront)/p/[slug]/page.tsx", "components/storefront/edit/EditModeBridge.tsx", "components/storefront/edit/EditModeBridgeLoader.tsx", "components/storefront/edit/TemplateShell.tsx"].sort());
    assert.match(read("components/storefront/edit/TemplateShell.tsx"), /\{editMode && <EditModeBridgeLoader pageKey=\{pageKey\}/);
    // exactly the wired pages use TemplateShell, and each declares a page key that is in EDIT_MODE_PAGES; no other page does
    const shellUsers = walk("app/(storefront)").filter((f) => /<TemplateShell /.test(read(f)));
    assert.equal(shellUsers.length, 15); // 10.3d: + checkout, checkout/success (the cart uses templateSlots + LockedRegion); 10.3a/b: 10 pages; 10.3c/e: + profile, profile/orders/[id], returns (login/signup/verify/forgot/reset via AccountPageShell; policies via PolicyPage)
    for (const f of shellUsers) { const k = /<TemplateShell pageKey="([a-z-]+)"/.exec(read(f))?.[1]; assert.ok(k && (EDIT_MODE_PAGES as readonly string[]).includes(k), f); }
    const loader = read("components/storefront/edit/EditModeBridgeLoader.tsx");
    assert.match(loader, /await import\("\.\/EditModeBridge"\)/);
    assert.ok(!/^import .*EditModeBridge"/m.test(loader), "the wrapper is imported dynamically (server side), never statically");
    const comp = read("components/storefront/edit/EditModeBridge.tsx");
    assert.match(comp, /import\("@\/lib\/cms\/editor-bridge-core"\)/);
    assert.ok(!/^import .*editor-(bridge|protocol)/m.test(comp), "no static import of the bridge core / protocol");
  });
  it("CSP: the edit-mode (framed) script-src is IDENTICAL to the visitor one (nonce + strict-dynamic, no unsafe-inline / wildcards), so a dynamically imported bridge chunk loads under the same policy", () => {
    const nonce = "abc123nonce";
    const visitor = buildCspHeader(nonce, "storefront", { dev: false });
    const canvas = buildCspHeader(nonce, "storefront", { dev: false, frameAncestorsSelf: true });
    const dir = (csp: string, name: string) => csp.split(";").map((x) => x.trim()).find((x) => x.startsWith(name + " "));
    assert.equal(dir(canvas, "script-src"), dir(visitor, "script-src"));
    assert.equal(dir(canvas, "script-src"), `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    assert.equal(dir(canvas, "style-src"), dir(visitor, "style-src"));
    assert.equal(dir(canvas, "connect-src"), dir(visitor, "connect-src"));
    assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(dir(canvas, "script-src")!));
    assert.equal(dir(canvas, "frame-ancestors"), "frame-ancestors 'self'");
    assert.equal(dir(visitor, "frame-ancestors"), "frame-ancestors 'none'");
  });
});
