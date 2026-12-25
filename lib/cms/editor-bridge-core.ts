// Module 17 step 4 (17.3 "EditModeBridge"): the DOM side of the canvas bridge. Loaded ONLY by components/storefront/edit/EditModeBridge.tsx,
// which the Home/About pages render only when isEditModeFor(tenant) is true, so visitors never download this file.
//
// Security model (17.3 / 17.17 section 9.3):
//  - inbound: accept a message only when event.source === window.parent AND event.origin === location.origin, then validate it with the strict
//    protocol schemas; everything else is dropped and counted. No inbound string is ever evaluated, inserted as HTML or used as a selector:
//    keys are matched by comparing attribute values, theme values pass a closed token/value grammar, text is never applied in this step.
//  - outbound: postMessage(..., location.origin) only (never "*"); tenant strings (href) travel as data.
//  - overlays are built with createElement + CSSOM property assignment (no innerHTML, no <style>), so the nonce-based CSP needs no change.
import {
  PROTOCOL_VERSION,
  envelope,
  isValidThemeVar,
  parseEditorMessage,
  type BridgeToEditorMessage,
  type EditorToBridgeMessage,
  type RectsPayload,
} from "./editor-protocol";
import { BRIDGE_INBOUND_LIMITS, FloodGuard, RefreshThrottle, createBatcher, fitRectsPayload, installMutationGuard, needsScroll, roundRect, sameJson, unionRects, type Rect } from "./editor-bridge-logic";
import type { PageKey } from "./shared";
import { createInlineEditor } from "./editor-inline-edit";

export interface BridgeOptions {
  pageKey: PageKey;
  buildId: string;
  /** router.refresh() (re-fetch server truth). Called through the 3 s client throttle. */
  refresh: () => void;
  win?: Window;
}

export interface BridgeHandle {
  stop(): void;
  /** Counters for tests: ignored (wrong source/origin/invalid) and dropped (flood) inbound messages. */
  stats(): { ignored: number; dropped: number; sent: number };
}

const RECTS_MIN_INTERVAL_MS = 120; // <= 8 messages/s sustained (budget: 10/s)
const REFRESH_MIN_MS = 3000;

const BLOCK_SEL = "[data-cms-block]";
const LOCKED_SEL = "[data-cms-locked]";
const FIELD_SEL = "[data-cms-field]";
const ITEM_SEL = "[data-cms-item]";
const LOCKED_KINDS = ["categories", "products", "stats", "bundles"] as const;
type LockedKind = (typeof LOCKED_KINDS)[number];

export function startBridge(opts: BridgeOptions): BridgeHandle {
  const win = (opts.win ?? window) as Window & typeof globalThis;
  const doc = win.document;
  const parent = win.parent;
  let sent = 0;
  let ignored = 0;
  const noop: BridgeHandle = { stop() {}, stats: () => ({ ignored, dropped: 0, sent }) };
  // Not framed: nothing to talk to. (The proxy only sets the edit header for iframe requests, so this is a belt-and-braces guard.)
  if (parent === win) return noop;

  const origin = win.location.origin;
  const uninstallGuard = installMutationGuard(win as never); // edit mode only: this module is never loaded for visitors
  const guard = new FloodGuard(BRIDGE_INBOUND_LIMITS);
  const throttle = new RefreshThrottle(REFRESH_MIN_MS);
  let selection: { sectionKey: string; field?: string } | null = null;
  let lockedSelection: LockedKind | null = null;
  let highlightKey: string | null = null;
  let errorFields: { sectionKey: string; field: string }[] = []; // fields the server rejected: their rects are reported so the editor can outline them
  let hoverKey: string | null = null;
  let hoverField: string | undefined;
  let hoverLocked = false;
  let lastHoverSent = "";
  let lastRects: RectsPayload | null = null;
  let refreshTimer: number | null = null;
  let stopped = false;
  let versionErrorSent = false;
  // The editor shell draws the selection / hover / locked overlays in ITS OWN document (above the iframe, scale-aware). Once the editor has said init,
  // the in-frame layer is hidden and skipped; it remains the fallback for a bare frame (no editor shell) and for the step-4 harness before init.
  let ownOverlay = true;

  const send = (type: BridgeToEditorMessage["type"], payload: unknown) => {
    if (stopped) return;
    try {
      parent.postMessage(envelope(type, payload), origin);
      sent++;
    } catch {
      /* a closed parent must never break the page */
    }
  };

  // 17.4: inline text editing (plain text only; see editor-inline-edit.ts). Refreshes are held back while a field is being edited.
  let refreshPending = false;
  const inline = createInlineEditor({
    win,
    send: (type, payload) => send(type, payload),
    getSelection: () => selection,
    onEnd: () => {
      if (refreshPending) {
        refreshPending = false;
        doRefresh();
      }
      drawOverlays();
      schedule();
    },
  });

  // ---- DOM lookups (attribute VALUES are compared as strings; no value is ever put into a selector) -----------------------------------------
  const blocks = (): HTMLElement[] => Array.from(doc.querySelectorAll<HTMLElement>(BLOCK_SEL));
  const blockByKey = (key: string): HTMLElement | null => blocks().find((b) => b.getAttribute("data-cms-section") === key) ?? null;

  /** Union rect of a display:contents wrapper's element children (document coordinates). */
  function measureBlock(block: HTMLElement): Rect | null {
    const anchor = block.querySelector<HTMLElement>("[data-cms-anchor]");
    const rects: Rect[] = [];
    // A child that is itself `display: contents` (a nested wrapper) has no box: measure ITS children instead (bounded depth).
    const visit = (el: Element, depth: number) => {
      const cs = win.getComputedStyle(el);
      if (cs.display === "none") return;
      if (cs.display === "contents") {
        if (depth < 4) for (const c of Array.from(el.children)) visit(c, depth + 1);
        return;
      }
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0) || cs.position === "fixed") return;
      rects.push({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    for (const el of anchor ? [anchor] : Array.from(block.children)) visit(el, 0);
    const u = unionRects(rects);
    return u ? { top: u.top + win.scrollY, left: u.left + win.scrollX, width: u.width, height: u.height } : null;
  }
  function measureEl(el: Element): Rect | null {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    return { top: r.top + win.scrollY, left: r.left + win.scrollX, width: r.width, height: r.height };
  }
  const blockOf = (el: Element | null): HTMLElement | null => (el ? (el.closest(BLOCK_SEL) as HTMLElement | null) : null);

  function collect(): RectsPayload {
    const bl: RectsPayload["blocks"] = [];
    for (const b of blocks()) {
      const key = b.getAttribute("data-cms-section");
      if (!key || bl.length >= 60) continue;
      const r = measureBlock(b);
      if (r && !bl.some((x) => x.sectionKey === key)) bl.push({ sectionKey: key, ...roundRect(r) });
    }
    const lk: RectsPayload["locked"] = [];
    for (const l of Array.from(doc.querySelectorAll<HTMLElement>(LOCKED_SEL))) {
      const kind = l.getAttribute("data-cms-locked");
      if (!(LOCKED_KINDS as readonly string[]).includes(kind ?? "") || lk.length >= 30) continue;
      const r = measureBlock(l);
      if (r) lk.push({ locked: kind as LockedKind, ...roundRect(r) });
    }
    let field: RectsPayload["field"] = null;
    if (selection?.field) {
      const b = blockByKey(selection.sectionKey);
      const el = b ? Array.from(b.querySelectorAll<HTMLElement>(FIELD_SEL)).find((f) => f.getAttribute("data-cms-field") === selection!.field) : undefined;
      const r = el ? measureEl(el) : null;
      if (r) field = { sectionKey: selection.sectionKey, field: selection.field, ...roundRect(r) };
    }
    // list item roots of the SELECTED section (the editor draws add / move / remove controls); stored index from data-cms-item "<list>:<index>"
    const items: NonNullable<RectsPayload["items"]> = [];
    const selBlock = selection ? blockByKey(selection.sectionKey) : null;
    if (selBlock && selection) {
      for (const it of Array.from(selBlock.querySelectorAll<HTMLElement>(ITEM_SEL))) {
        const m = /^([a-z0-9-]{1,40}):(\d{1,2})$/.exec(it.getAttribute("data-cms-item") ?? "");
        const r = m ? measureEl(it) : null;
        if (m && r && items.length < 30) items.push({ sectionKey: selection.sectionKey, list: m[1], index: Number(m[2]), ...roundRect(r) });
      }
    }
    const errors: NonNullable<RectsPayload["errors"]> = [];
    for (const ef of errorFields) {
      const b = blockByKey(ef.sectionKey);
      const el = b ? Array.from(b.querySelectorAll<HTMLElement>(FIELD_SEL)).find((f) => f.getAttribute("data-cms-field") === ef.field) : undefined;
      const r = el ? measureEl(el) : null;
      if (r && errors.length < 8) errors.push({ sectionKey: ef.sectionKey, field: ef.field, ...roundRect(r) });
    }
    return fitRectsPayload({
      pageKey: opts.pageKey,
      scrollY: Math.max(0, Math.round(win.scrollY)),
      docHeight: Math.max(0, Math.round(doc.documentElement.scrollHeight)),
      viewport: { w: Math.max(0, Math.round(win.innerWidth)), h: Math.max(0, Math.round(win.innerHeight)) },
      blocks: bl,
      locked: lk,
      field,
      ...(items.length ? { items } : {}),
      ...(errors.length ? { errors } : {}),
    });
  }

  // ---- overlay layer (fixed, pointer-events none, CSSOM only) --------------------------------------------------------------------------------
  const layer = doc.createElement("div");
  layer.setAttribute("data-cms-overlay", "");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483000", contain: "layout style" });
  const mkBox = (color: string, dashed: boolean) => {
    const el = doc.createElement("div");
    Object.assign(el.style, { position: "fixed", left: "0", top: "0", width: "0", height: "0", display: "none", boxSizing: "border-box", border: `2px ${dashed ? "dashed" : "solid"} ${color}`, borderRadius: "2px", willChange: "transform" });
    layer.appendChild(el);
    return el;
  };
  const hoverBox = mkBox("#2563eb", false);
  const selectBox = mkBox("#16a34a", false);
  const lockBox = mkBox("#9ca3af", true);
  const chip = doc.createElement("div");
  Object.assign(chip.style, { position: "fixed", left: "0", top: "0", display: "none", font: "600 11px/1 system-ui, sans-serif", color: "#fff", background: "#16a34a", padding: "3px 6px", borderRadius: "3px", whiteSpace: "nowrap" });
  layer.appendChild(chip);
  doc.body.appendChild(layer);

  function place(el: HTMLElement, r: Rect | null) {
    if (!r) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    el.style.transform = `translate(${Math.round(r.left - win.scrollX)}px, ${Math.round(r.top - win.scrollY)}px)`;
    el.style.width = `${Math.round(r.width)}px`;
    el.style.height = `${Math.round(r.height)}px`;
  }
  const humanise = (k: string) => k.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

  function drawOverlays() {
    if (!ownOverlay) return;
    // hover (pointer) or highlight (editor-driven)
    const hKey = hoverKey ?? highlightKey;
    let hr: Rect | null = null;
    if (hKey && !hoverLocked) {
      const b = blockByKey(hKey);
      if (b) {
        const f = hoverField ? Array.from(b.querySelectorAll<HTMLElement>(FIELD_SEL)).find((x) => x.getAttribute("data-cms-field") === hoverField) : undefined;
        hr = f ? measureEl(f) : measureBlock(b);
      }
    }
    place(hoverBox, hr);
    // selection
    let sr: Rect | null = null;
    let label = "";
    if (selection) {
      const b = blockByKey(selection.sectionKey);
      if (b) {
        const f = selection.field ? Array.from(b.querySelectorAll<HTMLElement>(FIELD_SEL)).find((x) => x.getAttribute("data-cms-field") === selection!.field) : undefined;
        sr = f ? measureEl(f) : measureBlock(b);
        label = humanise(selection.sectionKey);
      }
    }
    place(selectBox, sr);
    let lr: Rect | null = null;
    if (lockedSelection) {
      const l = Array.from(doc.querySelectorAll<HTMLElement>(LOCKED_SEL)).find((x) => x.getAttribute("data-cms-locked") === lockedSelection);
      lr = l ? measureBlock(l) : null;
      if (lr) label = `Live ${lockedSelection}`;
    }
    place(lockBox, lr);
    const anchor = sr ?? lr;
    if (anchor && label) {
      if (chip.textContent !== label) chip.textContent = label; // textContent only
      chip.style.display = "block";
      const top = Math.max(2, Math.round(anchor.top - win.scrollY) - 20);
      chip.style.transform = `translate(${Math.max(2, Math.round(anchor.left - win.scrollX))}px, ${top}px)`;
    } else chip.style.display = "none";
  }

  // ---- geometry reporting: ONE rAF-batched postMessage, unchanged payloads skipped ------------------------------------------------------------
  const batcher = createBatcher(
    () => {
      const next = collect();
      drawOverlays();
      if (lastRects && sameJson(lastRects, next)) return;
      lastRects = next;
      send("rects", next);
    },
    { raf: (cb) => win.requestAnimationFrame(cb), now: () => win.performance.now(), setTimer: (cb, ms) => win.setTimeout(cb, ms) },
    RECTS_MIN_INTERVAL_MS,
  );
  const schedule = () => batcher.schedule();

  const io = typeof win.IntersectionObserver === "function" ? new win.IntersectionObserver(schedule, { threshold: [0, 1] }) : null;
  const ro = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(schedule) : null;
  const observed = new WeakSet<Element>();
  function observeAll() {
    if (!ro) return;
    for (const b of [...blocks(), ...Array.from(doc.querySelectorAll<HTMLElement>(LOCKED_SEL))]) for (const c of Array.from(b.children)) if (!observed.has(c)) { observed.add(c); ro.observe(c); io?.observe(c); }
  }
  ro?.observe(doc.documentElement);
  observeAll();
  const mo = typeof win.MutationObserver === "function" ? new win.MutationObserver((list) => { if (list.every((r) => layer.contains(r.target))) return; observeAll(); schedule(); }) : null;
  mo?.observe(doc.body, { childList: true, subtree: true });
  const passive = { passive: true, capture: true } as const;
  win.addEventListener("scroll", schedule, passive);
  win.addEventListener("resize", schedule, { passive: true });
  doc.addEventListener("load", schedule, passive); // images / fonts finishing change geometry (capture: load does not bubble)
  void doc.fonts?.ready?.then(schedule);

  // ---- pointer: hover / select / navigation guard (capture phase, before any storefront handler) -----------------------------------------------
  function resolve(target: EventTarget | null): { sectionKey: string | null; field?: string; locked?: LockedKind; item?: { list: string; index: number } } {
    const el = target instanceof win.Element ? target : null;
    if (!el) return { sectionKey: null };
    const lockedEl = el.closest(LOCKED_SEL);
    if (lockedEl) {
      const k = lockedEl.getAttribute("data-cms-locked");
      if ((LOCKED_KINDS as readonly string[]).includes(k ?? "")) return { sectionKey: null, locked: k as LockedKind };
    }
    const block = blockOf(el);
    const key = block?.getAttribute("data-cms-section") ?? null;
    if (!key) return { sectionKey: null };
    const f = el.closest(FIELD_SEL)?.getAttribute("data-cms-field") ?? undefined;
    const itemAttr = el.closest(ITEM_SEL)?.getAttribute("data-cms-item") ?? "";
    const m = /^([a-zA-Z][a-zA-Z0-9]{0,39}):(\d{1,2})$/.exec(itemAttr);
    return { sectionKey: key, field: f, item: m ? { list: m[1], index: Number(m[2]) } : undefined };
  }

  let pendingHover: EventTarget | null = null;
  let hoverFrame = false;
  const onPointerMove = (e: Event) => {
    pendingHover = e.target;
    if (hoverFrame) return;
    hoverFrame = true;
    win.requestAnimationFrame(() => {
      hoverFrame = false;
      if (stopped) return;
      const r = resolve(pendingHover);
      hoverKey = r.sectionKey;
      hoverField = r.field;
      hoverLocked = !!r.locked;
      drawOverlays();
      const sig = `${hoverKey ?? ""}|${hoverField ?? ""}`;
      if (sig !== lastHoverSent) {
        lastHoverSent = sig;
        send("hover", hoverKey ? { sectionKey: hoverKey, ...(hoverField ? { field: hoverField } : {}) } : { sectionKey: null });
      }
    });
  };
  doc.addEventListener("pointermove", onPointerMove, passive);
  // The pointer leaving the frame (to the panels, the top bar, another window) must clear the hover: pointermove alone left the last block outlined.
  const onPointerLeave = () => {
    pendingHover = null;
    if (hoverFrame) return;
    hoverFrame = true;
    win.requestAnimationFrame(() => {
      hoverFrame = false;
      if (stopped) return;
      hoverKey = null;
      hoverField = undefined;
      hoverLocked = false;
      drawOverlays();
      if (lastHoverSent !== "|") {
        lastHoverSent = "|";
        send("hover", { sectionKey: null });
      }
    });
  };
  doc.documentElement.addEventListener("pointerleave", onPointerLeave);

  const stopEvent = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  const onClick = (e: Event) => {
    if (inline.isEditing() && e.target instanceof win.Element && e.target.closest("[data-cms-editing]")) {
      e.stopPropagation(); // clicks inside the field being edited belong to the caret
      return;
    }
    stopEvent(e);
    if (e.type === "dblclick") {
      inline.startFrom(e.target);
      return;
    }
    if (e.type !== "click") return;
    const target = e.target instanceof win.Element ? e.target : null;
    const a = target?.closest("a[href], area[href]") as HTMLAnchorElement | null;
    if (a) {
      let h = "";
      try {
        const u = new URL(a.href, win.location.href);
        h = u.protocol === "http:" || u.protocol === "https:" ? (u.origin === origin ? u.pathname + u.search + u.hash : u.href) : u.protocol + "//blocked";
      } catch {
        h = "";
      }
      send("navigate-request", { href: h.slice(0, 2048).replace(/[\u0000-\u001f\u007f]/g, ""), kind: "link" });
    }
    const r = resolve(e.target);
    if (r.locked) {
      lockedSelection = r.locked;
      selection = null;
      send("select", { pageKey: opts.pageKey, locked: r.locked });
    } else if (r.sectionKey) {
      lockedSelection = null;
      selection = { sectionKey: r.sectionKey, ...(r.field ? { field: r.field } : {}) };
      send("select", { pageKey: opts.pageKey, sectionKey: r.sectionKey, ...(r.field ? { field: r.field } : {}) });
      if (r.item) send("list-item-focus", { sectionKey: r.sectionKey, listName: r.item.list, index: r.item.index });
    }
    drawOverlays();
    schedule();
  };
  const onSubmit = (e: Event) => {
    stopEvent(e);
    const f = e.target instanceof win.HTMLFormElement ? e.target : null;
    let h = "";
    try {
      h = f ? new URL(f.action, win.location.href).pathname : "";
    } catch {
      h = "";
    }
    send("navigate-request", { href: h.slice(0, 2048), kind: "form" });
  };
  for (const t of ["click", "auxclick", "dblclick"]) doc.addEventListener(t, onClick, true);
  doc.addEventListener("submit", onSubmit, true);
  // Enter on a selected text field starts inline editing (keyboard path); never when focus is in a real form control.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || inline.isEditing() || e.isComposing) return;
    const tgt = e.target instanceof win.Element ? e.target : null;
    if (tgt && tgt.closest("input, textarea, select, [contenteditable]")) return;
    if (inline.startSelected()) stopEvent(e);
  };
  doc.addEventListener("keydown", onKeyDown, true);

  // ---- inbound (editor -> canvas) -------------------------------------------------------------------------------------------------------------
  function doRefresh() {
    if (inline.isEditing()) {
      refreshPending = true; // never swap the page under a field that has focus or an active composition
      return;
    }
    const wait = throttle.decide(win.performance.now());
    if (wait === 0) opts.refresh();
    else if (wait > 0) {
      refreshTimer = win.setTimeout(() => {
        refreshTimer = null;
        throttle.fired(win.performance.now());
        if (!stopped) opts.refresh();
      }, wait);
    }
  }
  function handle(m: EditorToBridgeMessage) {
    switch (m.type) {
      case "init":
        ownOverlay = false;
        layer.style.display = "none";
        selection = m.payload.selection ? { sectionKey: m.payload.selection.sectionKey, ...(m.payload.selection.field ? { field: m.payload.selection.field } : {}) } : null;
        inline.setReadonly(m.payload.readonly);
        lockedSelection = null;
        lastRects = null;
        schedule();
        send("ready", { pageKey: opts.pageKey });
        break;
      case "set-device":
        lastRects = null;
        schedule();
        break;
      case "select":
        selection = m.payload.sectionKey ? { sectionKey: m.payload.sectionKey, ...(m.payload.field ? { field: m.payload.field } : {}) } : null;
        lockedSelection = null;
        drawOverlays();
        schedule();
        break;
      case "scroll-to": {
        const b = blockByKey(m.payload.sectionKey);
        const r = b ? measureBlock(b) : null;
        if (r && needsScroll(r.top, r.height, win.scrollY, win.innerHeight)) win.scrollTo({ top: Math.max(0, Math.round(r.top) - 24), behavior: "auto" });
        break;
      }
      case "set-error-fields":
        errorFields = m.payload.fields.slice(0, 8);
        lastRects = null;
        schedule();
        break;
      case "highlight":
        highlightKey = m.payload.sectionKey;
        drawOverlays();
        break;
      case "list-item-focus": {
        const b = blockByKey(m.payload.sectionKey);
        const want = `${m.payload.listName}:${m.payload.index}`;
        const it = b ? Array.from(b.querySelectorAll<HTMLElement>(ITEM_SEL)).find((x) => x.getAttribute("data-cms-item") === want) : undefined;
        const r = it ? measureEl(it) : null;
        if (r) win.scrollTo({ top: Math.max(0, Math.round(r.top) - 80), behavior: "auto" });
        break;
      }
      case "measure-request": {
        const b = blockByKey(m.payload.sectionKey);
        const r = b ? measureBlock(b) : null;
        if (r) send("measure-result", { sectionKey: m.payload.sectionKey, width: Math.round(r.width), height: Math.round(r.height) });
        break;
      }
      case "apply-theme":
        for (const [k, v] of Object.entries(m.payload.vars)) if (isValidThemeVar(k, v)) doc.documentElement.style.setProperty(k, v);
        schedule();
        break;
      case "refresh":
        doRefresh();
        break;
      case "set-readonly":
        inline.setReadonly(m.payload.readonly);
        break;
      case "edit-begin":
        selection = { sectionKey: m.payload.sectionKey, field: m.payload.field };
        lockedSelection = null;
        inline.startSelected();
        break;
      case "edit-markdown":
        inline.markdown(m.payload.format, m.payload.href);
        break;
      case "apply-patch":
        inline.applyPatch(m.payload.sectionKey, m.payload.field, m.payload.value); // textContent only
        schedule();
        break;
    }
  }
  const onMessage = (event: MessageEvent) => {
    if (event.source !== parent || event.origin !== origin) {
      ignored++;
      return;
    }
    const parsed = parseEditorMessage(event.data);
    if (!parsed.ok) {
      ignored++;
      if (parsed.reason === "version" && !versionErrorSent) {
        versionErrorSent = true; // one answer is enough; a stale editor must not be able to make the canvas echo errors at message speed
        send("error", { code: "protocol-version" });
      }
      return;
    }
    if (!guard.allow(parsed.msg.type, win.performance.now())) return;
    handle(parsed.msg);
  };
  win.addEventListener("message", onMessage);

  send("hello", { protocolVersion: PROTOCOL_VERSION, buildId: opts.buildId, pageKey: opts.pageKey });
  schedule();

  return {
    stats: () => ({ ignored, dropped: guard.totalDropped, sent }),
    stop() {
      if (stopped) return;
      stopped = true;
      batcher.cancel();
      if (refreshTimer) win.clearTimeout(refreshTimer);
      ro?.disconnect();
      mo?.disconnect();
      io?.disconnect();
      win.removeEventListener("scroll", schedule, true);
      win.removeEventListener("resize", schedule);
      doc.removeEventListener("load", schedule, true);
      doc.removeEventListener("pointermove", onPointerMove, true);
      doc.documentElement.removeEventListener("pointerleave", onPointerLeave);
      for (const t of ["click", "auxclick", "dblclick"]) doc.removeEventListener(t, onClick, true);
      doc.removeEventListener("submit", onSubmit, true);
      doc.removeEventListener("keydown", onKeyDown, true);
      inline.stop();
      win.removeEventListener("message", onMessage);
      layer.remove();
      uninstallGuard();
    },
  };
}
