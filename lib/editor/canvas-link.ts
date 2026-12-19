// Module 17.6: a tiny module-level bridge between the Canvas (which owns the iframe and the cached bridge rects) and the section-management layer
// (drag ghost, insertion bars, section toolbar, context menu). The Canvas WRITES `frame`, `box`, `rects`, `view`; the layer READS them inside its own
// pointer handlers and rAF loops, so nothing here is React state and a pointer move never renders.
import type { RectsPayload } from "@/lib/cms/editor-protocol";
import type { DragRect } from "./drag-math";

export interface CanvasView { scale: number; width: number; height: number; boxW: number; boxH: number }

export const canvasLink: {
  frame: HTMLIFrameElement | null;
  /** The relative box that positions the overlay (the scaled frame box). */
  box: HTMLElement | null;
  rects: RectsPayload | null;
  view: CanvasView;
  painters: Set<() => void>;
  /** 17.11: send one message to the canvas bridge (the Brand panel's live `apply-theme` preview). Set by the Canvas; false when the canvas is not ready. */
  send: ((type: string, payload: unknown) => boolean) | null;
} = { frame: null, box: null, rects: null, view: { scale: 1, width: 1280, height: 800, boxW: 0, boxH: 0 }, painters: new Set(), send: null };

/** Called by the Canvas after each overlay paint; the layer repositions its own elements from the same cached rects. */
export function notifyPainted(): void {
  canvasLink.painters.forEach((fn) => fn());
}

/** Live scroll offset of the iframe document (same-origin), else the last reported one. */
export function frameScrollY(): number {
  try {
    const y = canvasLink.frame?.contentWindow?.scrollY;
    if (typeof y === "number" && Number.isFinite(y)) return y;
  } catch {
    /* cross-origin or detached */
  }
  return canvasLink.rects?.scrollY ?? 0;
}

/** Block rects (document space) for the keys the document knows, sorted by top. Cached by the caller for the duration of a drag. */
export function currentDragRects(order: readonly string[]): DragRect[] {
  const r = canvasLink.rects;
  if (!r) return [];
  const known = new Set(order);
  return r.blocks.filter((b) => known.has(b.sectionKey)).map((b) => ({ key: b.sectionKey, top: b.top, height: b.height })).sort((a, b) => a.top - b.top);
}
