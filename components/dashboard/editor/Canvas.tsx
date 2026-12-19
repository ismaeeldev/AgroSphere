"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { pagePath } from "@/lib/cms/page-paths";
import { EDIT_MODE_PAGES, type EditModePage } from "@/lib/cms/edit-attrs";
import type { BridgeToEditorMessage, RectsPayload } from "@/lib/cms/editor-protocol";
import { IMAGE_FIELD, toolbarPlacement } from "@/lib/editor/image-tools";
import { chipPlacement, computeOverlay, fitScale, frameHeight, neighbourSection, sameBox, type Box, type SelectionTarget } from "@/lib/editor/canvas-geometry";
import { CANVAS_HARD_TIMEOUT_MS, CANVAS_TIMEOUT_MS, canvasReducer, initialMachine } from "@/lib/editor/canvas-state";
import { DEVICE_WIDTH } from "@/lib/editor/devices";
import { fieldLabel, firstFieldOf, sectionLabel } from "@/lib/editor/selection-labels";
import { t } from "@/lib/editor/strings";
import { toast } from "@/lib/toast";
import { useEditorStore } from "@/stores/editorStore";
import { cn } from "@/lib/utils";
import { CanvasDisabled, CanvasFailure, CanvasOffline, CanvasUpdateRequired } from "./EditorStates";
import { useCanvasBridge } from "./useCanvasBridge";
import { ImageToolbar } from "./ImageToolbar";
import { SectionLayer } from "./outline/SectionLayer";
import { canvasLink, notifyPainted } from "@/lib/editor/canvas-link";
import { TextToolbar } from "./inline/TextToolbar";
import { handleInlineMessage } from "./inline/handleInlineMessage";
import { useInlineStore } from "./inline/inlineStore";
import { ItemControls } from "./inline/ItemControls";
import { ErrorOutlines } from "./inline/ErrorOutlines";
import { textToolbarMode } from "@/lib/editor/inline-fields";
import type { PageKey } from "@/lib/cms/shared";

// Module 17.3 step 5: the REAL canvas. A same-origin iframe of the tenant's own storefront in edit mode (`<public path>?__edit=1`), shown at the device width
// and scaled with a CSS transform (Fit / 100 %), so the storefront reflows exactly as it does for a visitor on that device and the editor never reflows it.
//
// Layers (all inside one relative box, in this order): iframe (interactive: the bridge selects / hovers / blocks navigation) < overlay layer (editor
// document, pointer-events none: selection ring, dashed hover, hatched locked regions, label chip) < state cards (skeleton, failure, update, offline).
// Overlay performance (17.16 section 7): rects arrive by postMessage into a REF (no React render per message), the iframe's own scroll event schedules ONE
// requestAnimationFrame, and that frame writes transform / width / height / opacity from the cached rects, skipping writes that did not change.
// Keyboard (17.16 sections 3-4 and 8): the canvas box is the single tab stop (the iframe itself is tabindex -1); Up / Down move between sections,
// Enter goes down a level (page > section > field), Esc (global shortcut) goes up. The Outline stays the accessible model of the page.
const CAPTION_H = 28;
const LOCK_SLOTS = 8;
const LINKS_TOAST_GAP_MS = 3000;

export type SessionState = "pending" | "ok" | "disabled" | "failed";

interface OverlayEls {
  sel: HTMLDivElement | null;
  hover: HTMLDivElement | null;
  chip: HTMLDivElement | null;
  tb: HTMLDivElement | null;
  tb2?: HTMLDivElement | null; // 17.4 text toolbar
  locked: (HTMLDivElement | null)[];
  lockLabels: (HTMLSpanElement | null)[];
}
interface Painted {
  sel: Box | null;
  hover: Box | null;
  chipKey: string;
  tbKey: string;
  tb2Key?: string;
  locked: (Box | null)[];
}

function isEditPage(k: string): boolean {
  return (EDIT_MODE_PAGES as readonly string[]).includes(k) || k === "global";
}
/** 17.10 10.4: the "Header & footer" entry edits the global header / footer on the storefront HOME (the iframe's bridge says hello as "home"). */
const canvasPageOf = (k: string): string => (k === "global" ? "home" : k);
const isGlobalRegion = (k: string): boolean => k === "header" || k === "footer";

export function Canvas({ buildId, session, onRetrySession, onOpenGlobal }: { buildId: string; session: SessionState; onRetrySession: () => void; /** 17.10 10.4: a click on the header / footer of any other page opens the "Header & footer" entry on that region. */ onOpenGlobal?: (section: string) => void }) {
  const device = useEditorStore((s) => s.device);
  const zoom = useEditorStore((s) => s.zoom);
  const pageKey = useEditorStore((s) => s.pageKey);
  const readOnly = useEditorStore((s) => s.readOnly);
  const offline = useEditorStore((s) => s.offline);
  const refreshTick = useEditorStore((s) => s.refreshTick);
  const imageSelected = useEditorStore((s) => s.selection !== null && s.field === IMAGE_FIELD);
  const hasSelection = useEditorStore((s) => s.selection !== null || s.lockedSel !== null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  const [machine, dispatch] = useReducer(canvasReducer, undefined, () => initialMachine(!useEditorStore.getState().offline));

  // ---- geometry: ResizeObserver on the canvas surround, never polling ----
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setAvail({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = DEVICE_WIDTH[device];
  const scale = fitScale(avail.w, width, zoom);
  const height = frameHeight(avail.h - CAPTION_H, scale);
  const view = useRef({ scale, width, height, boxW: 0, boxH: 0 });
  // Layout effect (not render): refs are written after commit, before any passive effect or event handler reads them.
  useLayoutEffect(() => {
    view.current = { scale, width, height, boxW: Math.round(width * scale), boxH: Math.round(height * scale) };
    canvasLink.view = view.current; // 17.6: the section layer (drag, insertion bars) reads the same geometry
  });

  // ---- overlay painter (imperative) ----
  const rectsRef = useRef<RectsPayload | null>(null);
  const els = useRef<OverlayEls>({ sel: null, hover: null, chip: null, tb: null, locked: [], lockLabels: [] });
  const painted = useRef<Painted>({ sel: null, hover: null, chipKey: "", tbKey: "", locked: [] });
  const chipW = useRef(0);
  const raf = useRef(0);
  const phaseRef = useRef(machine.phase);
  useLayoutEffect(() => { phaseRef.current = machine.phase; });

  const place = (el: HTMLElement | null, box: Box | null, prev: Box | null): Box | null => {
    if (!el) return prev;
    if (!box) {
      if (prev) el.style.opacity = "0";
      return null;
    }
    if (!sameBox(prev, box)) {
      el.style.transform = `translate(${box.x.toFixed(2)}px, ${box.y.toFixed(2)}px)`;
      el.style.width = `${box.w.toFixed(2)}px`;
      el.style.height = `${box.h.toFixed(2)}px`;
    }
    if (!prev) el.style.opacity = "1";
    return box;
  };

  const paint = useCallback(() => {
    raf.current = 0;
    const v = view.current;
    const st = useEditorStore.getState();
    const rects = phaseRef.current === "ready" && rectsRef.current && rectsRef.current.viewport.w === v.width ? rectsRef.current : null;
    let scrollY = rects?.scrollY ?? 0;
    try {
      const y = frameRef.current?.contentWindow?.scrollY; // same-origin: the live scroll offset, so the overlay never trails the page
      if (typeof y === "number" && Number.isFinite(y)) scrollY = y;
    } catch {
      /* cross-origin or detached: fall back to the last reported scroll */
    }
    const sel: SelectionTarget = st.lockedSel ? { kind: "locked", locked: st.lockedSel } : st.selection ? { kind: "section", key: st.selection, field: st.field ?? undefined } : null;
    const m = computeOverlay(rects, scrollY, v.scale, sel, st.hoverKey, v.boxW, v.boxH, canvasPageOf(st.pageKey));
    const e = els.current;
    const p = painted.current;
    p.sel = place(e.sel, m.selection, p.sel);
    p.hover = place(e.hover, m.hover, p.hover);
    for (let i = 0; i < LOCK_SLOTS; i++) {
      const item = m.locked[i];
      if (item && e.lockLabels[i]) {
        const label = t("locked.chip", { name: item.kind });
        if (e.lockLabels[i]!.textContent !== label) e.lockLabels[i]!.textContent = label;
      }
      p.locked[i] = place(e.locked[i] ?? null, item?.box ?? null, p.locked[i] ?? null);
    }
    // 17.5 floating image toolbar: above the selected image field (transform + opacity only), flipped below / clamped by toolbarPlacement
    const tb = e.tb;
    if (tb) {
      const show = !!m.selection && m.selectionKind === "field" && sel?.kind === "section" && sel.field === IMAGE_FIELD && !st.readOnly && !st.sessionEnded;
      if (!show) {
        if (p.tbKey) tb.dataset.shown = "false";
        p.tbKey = "";
      } else {
        const pos = toolbarPlacement(m.selection!, v.boxW, v.boxH, tb.offsetWidth, tb.offsetHeight);
        const key = `${pos.x.toFixed(1)}|${pos.y.toFixed(1)}`;
        if (key !== p.tbKey) {
          tb.style.transform = `translate(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px)`;
          p.tbKey = key;
        }
        if (tb.dataset.shown !== "true") tb.dataset.shown = "true";
      }
    }
    // 17.4 floating text toolbar (Edit, Link): same placement rule as the image toolbar
    const tb2 = e.tb2;
    if (tb2) {
      // computed from the stores in THIS pass (not from the toolbar's data-active attribute, which only changes after React commits): no one-frame lag
      const mode = textToolbarMode(st.pageKey as PageKey, st.selection, st.field, useInlineStore.getState().editing, st.readOnly || st.sessionEnded);
      const show = mode !== "none" && !!m.selection && m.selectionKind === "field" && sel?.kind === "section" && !st.readOnly && !st.sessionEnded;
      if (!show) {
        if (p.tb2Key) tb2.dataset.shown = "false";
        p.tb2Key = "";
      } else {
        const pos = toolbarPlacement(m.selection!, v.boxW, v.boxH, tb2.offsetWidth, tb2.offsetHeight);
        const key = `${pos.x.toFixed(1)}|${pos.y.toFixed(1)}`;
        if (key !== p.tb2Key) {
          tb2.style.transform = `translate(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px)`;
          p.tb2Key = key;
        }
        if (tb2.dataset.shown !== "true") tb2.dataset.shown = "true";
      }
    }
    // label chip: "Hero" or "Hero > Heading", above the selection (below when there is no room)
    const chip = e.chip;
    if (chip) {
      if (!m.selection || !sel) {
        if (p.chipKey) chip.style.opacity = "0";
        p.chipKey = "";
      } else {
        let label: string;
        if (sel.kind === "locked") label = t("locked.chip", { name: sel.locked });
        else label = sel.field ? `${sectionLabel(st.pageKey as EditModePage, sel.key)} › ${fieldLabel(st.pageKey as EditModePage, sel.key, sel.field)}` : sectionLabel(st.pageKey as EditModePage, sel.key);
        if (chip.textContent !== label) {
          chip.textContent = label;
          chipW.current = chip.offsetWidth;
        }
        const pos = chipPlacement(m.selection, v.boxW, v.boxH, chipW.current);
        const key = `${label}|${pos.x.toFixed(1)}|${pos.y.toFixed(1)}`;
        if (key !== p.chipKey) {
          chip.style.transform = `translate(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px)`;
          if (!p.chipKey) chip.style.opacity = "1";
          p.chipKey = key;
        }
      }
    }
    notifyPainted(); // 17.6: reposition the section toolbar / insertion bar from the same cached rects
  }, []);
  const schedule = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(paint);
  }, [paint]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => () => { canvasLink.frame = null; canvasLink.box = null; canvasLink.rects = null; }, []);

  // scale / size / phase changes repaint from the cache (the cached rects are in DOCUMENT coordinates, so a new scale never needs new rects)
  useLayoutEffect(() => {
    schedule();
  }, [scale, width, height, machine.phase, imageSelected, schedule]);

  // selection / hover changes (from the canvas, the Outline or the keyboard) repaint and, when they did not originate in the canvas, tell the canvas
  const fromCanvas = useRef(false);
  const sendRef = useRef<(type: string, payload: unknown) => boolean>(() => false);
  const send = useCallback((type: string, payload: unknown) => sendRef.current(type, payload), []);
  const bridge = useCanvasBridge({
    frameRef,
    pageKey: canvasPageOf(pageKey),
    buildId,
    epoch: machine.attempt,
    isKnownSection: (k) => useEditorStore.getState().doc.order.includes(k) || (isGlobalRegion(k) && useEditorStore.getState().pageKey !== "global"),
    onMessage: (m) => onBridgeMessage(m),
  });
  const bridgeSend = bridge.send as unknown as (type: string, payload: unknown) => boolean;
  useLayoutEffect(() => { sendRef.current = bridgeSend; canvasLink.send = (type, payload) => sendRef.current(type, payload); });
  const lastLinksToast = useRef(0);
  const scrollDetach = useRef<(() => void) | null>(null);

  function onBridgeMessage(m: BridgeToEditorMessage) {
    const st = useEditorStore.getState();
    switch (m.type) {
      case "hello": {
        const sel = st.selection ? { sectionKey: st.selection, ...(st.field ? { field: st.field } : {}) } : null;
        send("init", { device: st.device, selection: sel, readonly: st.readOnly || st.sessionEnded });
        scrollDetach.current?.();
        try {
          const w = frameRef.current?.contentWindow;
          if (w) {
            w.addEventListener("scroll", schedule, { passive: true });
            scrollDetach.current = () => {
              try {
                w.removeEventListener("scroll", schedule);
              } catch {
                /* frame already gone */
              }
            };
          }
        } catch {
          scrollDetach.current = null;
        }
        break;
      }
      case "rects":
        rectsRef.current = m.payload;
        canvasLink.rects = m.payload;
        schedule();
        break;
      case "hover":
        if (isGlobalRegion(m.payload.sectionKey ?? "") && !st.doc.order.includes(m.payload.sectionKey ?? "")) break; // header / footer of another page: not part of this document
        st.setHover(m.payload.sectionKey);
        break;
      case "select": {
        if (m.payload.sectionKey && isGlobalRegion(m.payload.sectionKey) && !st.doc.order.includes(m.payload.sectionKey)) {
          onOpenGlobal?.(m.payload.sectionKey);
          break;
        }
        fromCanvas.current = true;
        if (m.payload.locked) st.selectLocked(m.payload.locked);
        else st.select(m.payload.sectionKey ?? null, m.payload.field ?? null);
        fromCanvas.current = false;
        // the keyboard model lives in the editor document (Esc, arrows, Enter). Delayed a beat: a double-click (inline edit, 17.4) sends two selects BEFORE
        // edit-start, and stealing focus from the field that is about to be edited would end the edit at once.
        setTimeout(() => {
          if (useInlineStore.getState().editing) return;
          try { if (frameRef.current?.contentDocument?.activeElement?.hasAttribute("data-cms-editing")) return; } catch { /* frame gone */ }
          keysRef.current?.focus({ preventScroll: true });
        }, 250);
        break;
      }
      case "navigate-request": {
        const now = Date.now();
        if (now - lastLinksToast.current > LINKS_TOAST_GAP_MS) {
          lastLinksToast.current = now;
          toast.info(t("shell.canvasLinksOff"));
        }
        break;
      }
      case "error":
        if (m.payload.code === "unsupported-page" || m.payload.code === "unsupported") dispatch({ t: "frame-error" });
        break;
      default:
        handleInlineMessage(m); // 17.4: edit-start / text-edit / edit-commit / edit-cancel
        break;
    }
  }

  useEffect(() => useInlineStore.subscribe((s, prev) => { if (s.editing !== prev.editing) schedule(); }), [schedule]);
  useEffect(() => {
    const unsub = useEditorStore.subscribe((s, prev) => {
      if (s.hoverKey !== prev.hoverKey) schedule();
      if (s.selection !== prev.selection || s.field !== prev.field || s.lockedSel !== prev.lockedSel) {
        schedule();
        if (fromCanvas.current) return;
        send("select", { sectionKey: s.selection, ...(s.selection && s.field ? { field: s.field } : {}) });
        if (s.selection && s.selection !== prev.selection) send("scroll-to", { sectionKey: s.selection });
      }
    });
    return unsub;
  }, [schedule, send]);
  useEffect(() => () => scrollDetach.current?.(), []);

  // ---- machine events ----
  useEffect(() => {
    if (session === "ok" && machine.phase === "waiting-session") dispatch({ t: "session-ok" });
    else if (session === "disabled") dispatch({ t: "session-disabled" });
    else if (session === "failed" && machine.phase === "waiting-session") dispatch({ t: "session-failed" });
  }, [session, machine.phase]);
  const wasOffline = useRef(offline);
  const onRetrySessionRef = useRef(onRetrySession);
  useLayoutEffect(() => { onRetrySessionRef.current = onRetrySession; });
  const sessionRef = useRef(session);
  useLayoutEffect(() => { sessionRef.current = session; });
  useEffect(() => {
    dispatch({ t: offline ? "offline" : "online" });
    // back online (not the first run) after a failed session: the machine restarts into waiting-session, so a fresh token must be requested
    if (!offline && wasOffline.current && sessionRef.current === "failed") onRetrySessionRef.current();
    wasOffline.current = offline;
  }, [offline]);
  // the frame source changes with readOnly (no bridge in read-only): restart the machine instead of leaving it stuck
  const lastReadOnly = useRef(readOnly);
  useEffect(() => {
    if (lastReadOnly.current === readOnly) return;
    lastReadOnly.current = readOnly;
    dispatch({ t: "reset" });
  }, [readOnly]);
  useEffect(() => {
    const s = bridge.state.status;
    if (s === "update-required") dispatch({ t: "update-required" });
    else if (s === "connected") dispatch({ t: "connected" });
    else if (s === "ready") dispatch({ t: "ready" });
  }, [bridge.state.status]);
  useEffect(() => {
    if (machine.phase !== "loading") return;
    const slow = setTimeout(() => dispatch({ t: "slow" }), CANVAS_TIMEOUT_MS);
    const hard = setTimeout(() => dispatch({ t: "timeout" }), CANVAS_HARD_TIMEOUT_MS);
    return () => {
      clearTimeout(slow);
      clearTimeout(hard);
    };
  }, [machine.phase, machine.attempt]);

  // ---- device switch: the frame width is set at once; the content fades in 120 ms (opacity only, none under reduced motion) ----
  const lastDevice = useRef(device); // compare, not a first-run flag: React strict mode runs mount effects twice in dev
  useEffect(() => {
    if (lastDevice.current === device) return;
    lastDevice.current = device;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce) frameRef.current?.animate?.([{ opacity: 0.4 }, { opacity: 1 }], { duration: 120, easing: "cubic-bezier(0.22,1,0.36,1)" });
    send("set-device", { width });
  }, [device, width, send]);

  // ---- refresh after publish ----
  const lastTick = useRef(refreshTick);
  useEffect(() => {
    if (refreshTick === lastTick.current) return;
    lastTick.current = refreshTick;
    send("refresh", {});
  }, [refreshTick, send]);

  // ---- retry / reload ----
  const retry = useCallback(() => {
    onRetrySession();
    dispatch({ t: "retry" });
    requestAnimationFrame(() => keysRef.current?.focus({ preventScroll: true })); // the failure card unmounts and would drop focus to the body
  }, [onRetrySession]);

  // ---- keyboard on the single canvas tab stop ----
  const keysRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || machine.phase !== "ready") return;
    const st = useEditorStore.getState();
    const scrollFrame = (dy: number) => {
      try {
        frameRef.current?.contentWindow?.scrollBy({ top: dy, behavior: "auto" });
      } catch {
        /* ignore */
      }
    };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = neighbourSection(st.doc.order, st.selection, e.key === "ArrowDown" ? 1 : -1);
      if (next) st.select(next);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (st.lockedSel) return;
      if (!st.selection) {
        const first = st.doc.order[0];
        if (first) st.select(first);
      } else if (!st.field) {
        const f = firstFieldOf(st.pageKey as EditModePage, st.selection);
        if (f) st.select(st.selection, f);
      }
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      scrollFrame((e.key === "PageDown" ? 1 : -1) * Math.round(view.current.height * 0.85));
    }
  };

  const supported = isEditPage(pageKey);
  const src = supported ? `${pagePath(pageKey)}${readOnly ? "" : pageKey === "global" ? "?__edit=1&__scope=global" : "?__edit=1"}` : null;
  const showFrame = supported && (machine.phase === "loading" || machine.phase === "ready");
  const ready = machine.phase === "ready";
  const zoomPct = Math.round(scale * 100);

  return (
    <div ref={wrapRef} data-testid="editor-canvas" data-phase={machine.phase} className="relative min-h-0 min-w-0 flex-1 overflow-auto ed-stage p-6" style={{ zIndex: "var(--ed-z-canvas)" }}>
      <p className="mx-auto flex items-center justify-center text-xs text-muted-foreground tabular-nums" style={{ height: CAPTION_H, width: Math.round(width * scale) }} data-testid="canvas-size">
        {t("shell.canvasSize", { width, zoom: zoomPct })}
      </p>
      <div
        // eslint-disable-next-line react-hooks/immutability -- ref callback registers the DOM node on the module-level canvas link (not render state)
        ref={(el) => { keysRef.current = el; canvasLink.box = el; }}
        role="group"
        tabIndex={0}
        aria-label={t("shell.canvasKeys")}
        onKeyDown={onKeyDown}
        data-testid="canvas-box"
        data-device={device}
        data-frame-width={width}
        data-scale={scale.toFixed(4)}
        data-selected={hasSelection ? "true" : undefined}
        className={cn("relative mx-auto overflow-hidden ed-frame-shell rounded-xl border bg-card outline-none", FOCUS_RING, "data-[selected=true]:focus-visible:ring-0")} // with a selection, the selection outline IS the focus ring (17.16 section 2)
        style={{ width: Math.round(width * scale), height: Math.round(height * scale), visibility: avail.w > 0 ? undefined : "hidden" }} // hidden until the first measurement: no scale-1 flash
      >
        {showFrame && src ? (
          <div className="ed-frame absolute left-0 top-0 bg-white" style={{ width, height, transform: scale === 1 ? undefined : `scale(${scale})` }}>
            <iframe
              key={`${machine.attempt}-${readOnly ? "ro" : "rw"}`}
              ref={(el) => { frameRef.current = el; canvasLink.frame = el; }}
              data-testid="canvas-frame"
              title={t("shell.canvasLabel")}
              src={src}
              tabIndex={-1}
              sandbox="allow-same-origin allow-scripts"
              referrerPolicy="same-origin"
              allow=""
              loading="eager"
              onLoad={() => {
                if (readOnly) dispatch({ t: "ready" });
              }}
              onError={() => dispatch({ t: "frame-error" })}
              className={cn("block size-full border-0 bg-white transition-opacity duration-200 motion-reduce:transition-none", ready ? "opacity-100" : "opacity-0")}
            />
          </div>
        ) : null}

        <ImageToolbar elRef={(el) => { els.current.tb = el; }} />
        <TextToolbar elRef={(el) => { els.current.tb2 = el; }} send={send} onLayout={paint} />
        {pageKey === "global" ? null : <SectionLayer />}
        <ItemControls />
        <ErrorOutlines send={send} />

        {/* overlay layer: in the editor document, above the iframe, never receives the pointer */}
        <div aria-hidden="true" data-testid="canvas-overlay" className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: "var(--ed-z-overlay)" }}>
          {Array.from({ length: LOCK_SLOTS }, (_, i) => (
            <div
              key={i}
              ref={(el) => {
                els.current.locked[i] = el;
              }}
              data-ov="locked"
              className="ed-ov ed-locked ed-ov-locked"
            >
              <span className="absolute left-1.5 top-1.5 inline-flex min-h-6 items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs font-medium text-muted-foreground">
                <Lock className="size-3.5" aria-hidden="true" />
                <span
                  ref={(el) => {
                    els.current.lockLabels[i] = el;
                  }}
                />
              </span>
            </div>
          ))}
          <div ref={(el) => { els.current.hover = el; }} data-ov="hover" className="ed-ov ed-ov-hover" />
          <div ref={(el) => { els.current.sel = el; }} data-ov="selection" className="ed-ov ed-ov-sel" />
          <div ref={(el) => { els.current.chip = el; }} data-ov="chip" className="ed-ov-chip rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground" />
        </div>

        {machine.phase === "waiting-session" || machine.phase === "loading" ? (
          <div data-testid="canvas-skeleton" className="absolute inset-0 flex flex-col gap-4 bg-card p-5" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}>
            <p role="status" className={machine.slow ? "text-sm text-muted-foreground" : "sr-only"}>{machine.slow ? t("shell.stillLoading") : t("shell.loading")}</p>
            <div aria-hidden="true" className="flex items-center gap-3"><Skeleton className="h-8 w-28" /><div className="flex-1" /><Skeleton className="h-8 w-16" /><Skeleton className="h-8 w-16" /></div>
            <Skeleton aria-hidden="true" className="h-48 w-full" />
            <Skeleton aria-hidden="true" className="h-6 w-2/3" />
            <Skeleton aria-hidden="true" className="h-6 w-1/2" />
            <Skeleton aria-hidden="true" className="h-32 w-full" />
          </div>
        ) : null}
        {machine.phase === "failed" || !supported ? (
          <div data-testid="canvas-failed" className="absolute inset-0 grid place-items-center overflow-auto bg-card p-4" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}><CanvasFailure onRetry={retry} /></div>
        ) : null}
        {machine.phase === "offline" ? (
          <div data-testid="canvas-offline" className="absolute inset-0 grid place-items-center overflow-auto bg-card p-4" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}><CanvasOffline onRetry={retry} /></div>
        ) : null}
        {machine.phase === "update-required" ? (
          <div data-testid="canvas-update" className="absolute inset-0 grid place-items-center overflow-auto bg-card p-4" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}><CanvasUpdateRequired onReload={() => window.location.reload()} /></div>
        ) : null}
        {machine.phase === "disabled" ? (
          <div data-testid="canvas-disabled" className="absolute inset-0 grid place-items-center overflow-auto bg-card p-4" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}><CanvasDisabled /></div>
        ) : null}
      </div>
    </div>
  );
}
