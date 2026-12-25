"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { canvasLink, currentDragRects, frameScrollY } from "@/lib/editor/canvas-link";
import { DRAG_START_PX, LONG_PRESS_MS, LONG_PRESS_SLOP_PX, autoScrollSpeed, dragStarted, dropSlot, dropTarget, isNoopDrop, slotY, toIndexForMove, type DragRect } from "@/lib/editor/drag-math";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { addBlock, moveBlock, nameOf } from "./section-actions";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6 canvas drag. The editor (never the storefront) owns the whole gesture: a transparent full-screen layer captures the pointer while the
// iframe is set to pointer-events:none, so the drag survives the iframe edge. ALL drag state lives in refs: React renders once when the layer mounts
// and once when it unmounts, never per pointer move. The ghost moves with transform only inside one requestAnimationFrame loop; hit-testing is a
// binary search over the rects cached at drag start (re-read only when the bridge reports new ones).

const SETTLE_MS = 180;
export type DragSource = { kind: "move"; key: string } | { kind: "add"; type: string; label: string };
interface PointerInfo { clientX: number; clientY: number; pointerId: number; pointerType: string }

/** The grip / library card calls `dragBus.start(...)` from its pointerdown. Null until the layer is mounted. */
export const dragBus: { start: ((src: DragSource, e: PointerInfo) => void) | null } = { start: null };

interface Drag {
  src: DragSource;
  pid: number;
  type: string;
  x0: number;
  y0: number;
  x: number;
  y: number;
  phase: "pending" | "drag";
  timer: ReturnType<typeof setTimeout> | null;
  rects: DragRect[];
  rectsRef: unknown;
  slot: number;
  valid: boolean;
  bandSince: number;
  raf: number;
  last: number;
  from: number;
}

export function DragLayer() {
  const [active, setActive] = useState<{ label: string; pid: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const reduce = useRef(false);

  const finish = (commit: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.timer) clearTimeout(d.timer);
    cancelAnimationFrame(d.raf);
    cleanup.current?.();
    cleanup.current = null;
    if (canvasLink.frame) canvasLink.frame.style.pointerEvents = "";
    useSectionUi.getState().set({ dragging: false });
    const st = useEditorStore.getState();
    if (d.phase === "drag") {
      if (commit && d.valid) {
        if (d.src.kind === "move") {
          if (!isNoopDrop(d.from, d.slot)) moveBlock(d.src.key, toIndexForMove(d.from, d.slot));
        } else addBlock(d.src.type, d.slot);
      } else st.announce(t("drag.cancelled"));
      // drag-settle (17.16 motion): the ghost glides to the drop line over 180 ms (transform + opacity only); reduced motion ends it at once
      const g = ghost.current;
      const target = line.current?.style.transform;
      if (commit && d.valid && g && target && !reduce.current) {
        g.style.transition = "transform 180ms ease-out, opacity 180ms linear";
        g.style.transform = target;
        g.style.opacity = "0";
        setTimeout(() => { if (!drag.current) setActive(null); }, SETTLE_MS);
      } else setActive(null);
    }
  };

  const frame = (now: number) => {
    const d = drag.current;
    if (!d || d.phase !== "drag") return;
    d.raf = requestAnimationFrame(frame);
    const dt = Math.min(64, now - (d.last || now));
    d.last = now;
    const box = canvasLink.box?.getBoundingClientRect();
    const sc = canvasLink.view.scale || 1;
    if (canvasLink.rects !== d.rectsRef) { // the bridge re-reported (after a scroll settled): rebuild the cache once
      d.rects = currentDragRects(useEditorStore.getState().doc.order);
      d.rectsRef = canvasLink.rects;
    }
    if (ghost.current) ghost.current.style.transform = `translate3d(${d.x + 14}px, ${d.y + 10}px, 0)${reduce.current ? "" : " scale(1.02)"}`;
    if (!box || !line.current || !chip.current) return;
    const inside = d.x >= box.left && d.x <= box.right && d.y >= box.top && d.y <= box.bottom;
    // auto-scroll inside the edge bands (<= 600 px/s, quadratic ease-in, ramped by time in the band)
    const speed = inside ? autoScrollSpeed(d.y, box.top, box.bottom, d.bandSince ? now - d.bandSince : 0) : 0;
    if (speed !== 0) {
      if (!d.bandSince) d.bandSince = now;
      try { canvasLink.frame?.contentWindow?.scrollBy(0, (speed * dt) / 1000); } catch { /* detached */ }
    } else d.bandSince = 0;
    if (!inside || d.rects.length === 0) {
      d.valid = false;
      line.current.style.opacity = "0";
      chip.current.style.opacity = "0";
      return;
    }
    const docY = (d.y - box.top) / sc + frameScrollY();
    const slot = dropSlot(d.rects, docY);
    const slotChanged = slot !== d.slot;
    d.slot = slot;
    d.valid = true;
    const y = box.top + (slotY(d.rects, slot) - frameScrollY()) * sc;
    const noop = d.src.kind === "move" && isNoopDrop(d.from, slot);
    line.current.style.transform = `translate3d(${box.left}px, ${Math.max(box.top, Math.min(box.bottom - 3, y - 1.5))}px, 0)`;
    line.current.style.width = `${box.width}px`;
    line.current.style.opacity = noop ? "0.35" : "1";
    chip.current.style.opacity = "1";
    chip.current.style.transform = `translate3d(${box.left + 8}px, ${Math.max(box.top + 2, Math.min(box.bottom - 26, y + 6))}px, 0)`;
    if (slotChanged || !chip.current.textContent) {
      const tg = dropTarget(useEditorStore.getState().doc.order, d.rects, slot);
      const name = tg ? nameOf(tg.neighbour) : "";
      chip.current.textContent = !tg ? t("drag.here") : t(tg.where === "above" ? "drag.above" : "drag.below", { name });
    }
  };

  const begin = (d: Drag) => {
    d.phase = "drag";
    const st = useEditorStore.getState();
    d.rects = currentDragRects(st.doc.order);
    d.rectsRef = canvasLink.rects;
    d.from = d.src.kind === "move" ? st.doc.order.indexOf(d.src.key) : -1;
    d.last = 0;
    reduce.current = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (canvasLink.frame) canvasLink.frame.style.pointerEvents = "none";
    useSectionUi.getState().set({ dragging: true, menu: null });
    setActive({ label: d.src.kind === "move" ? nameOf(d.src.key) : d.src.label, pid: d.pid });
  };

  // eslint-disable-next-line react-hooks/immutability -- dragBus is a module-level imperative channel the row handles call into
  dragBus.start = (src, e) => {
    if (drag.current || useEditorStore.getState().readOnly) return;
    const touch = e.pointerType !== "mouse";
    const d: Drag = { src, pid: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, phase: "pending", timer: null, rects: [], rectsRef: null, slot: -1, valid: false, bandSince: 0, raf: 0, last: 0, from: -1 };
    drag.current = d;
    if (touch) d.timer = setTimeout(() => { if (drag.current === d && d.phase === "pending") begin(d); }, LONG_PRESS_MS); // long-press 400 ms on a coarse pointer
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== d.pid) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (d.phase === "pending") {
        const far = dragStarted(d.x - d.x0, d.y - d.y0, touch ? LONG_PRESS_SLOP_PX : DRAG_START_PX);
        if (far && !touch) begin(d);
        else if (far && touch) finish(false); // moved before the long press fired: it was a scroll / tap, not a drag
      }
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === d.pid) finish(true); };
    const abort = (ev: PointerEvent) => { if (ev.pointerId === d.pid) finish(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
    const blur = () => finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", abort);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", blur);
    cleanup.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", abort);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", blur);
    };
  };

  useLayoutEffect(() => {
    if (!active) return;
    const d = drag.current;
    if (!d) return;
    try { layer.current?.setPointerCapture(active.pid); } catch { /* the pointer ended already */ }
    d.raf = requestAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useLayoutEffect(() => () => {
    dragBus.start = null;
    finish(false);
  }, []);

  if (!active) return null;
  return createPortal(
    <div ref={layer} data-testid="drag-layer" aria-hidden="true" className="fixed inset-0 cursor-grabbing touch-none select-none" style={{ zIndex: "var(--ed-z-popover)" }} onContextMenu={(e) => e.preventDefault()}>
      <div ref={line} data-testid="drag-line" className="absolute left-0 top-0 h-[3px] rounded-full bg-primary opacity-0" />
      <div ref={chip} data-testid="drag-chip" className="absolute left-0 top-0 whitespace-nowrap rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground opacity-0" />
      <div ref={ghost} data-testid="drag-ghost" className="absolute left-0 top-0 max-w-64 truncate rounded-md border bg-card px-3 py-2 text-sm font-medium opacity-90 shadow-lg" style={{ willChange: "transform" }}>
        {active.label}
      </div>
    </div>,
    document.body
  );
}
