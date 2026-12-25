// Module 17.6: pure math for drag and drop. No DOM, no React. Rects are the bridge's DOCUMENT-space block rects (unscaled), sorted by top; the
// pointer is converted to document space by the caller. Hit-testing is a binary search over block midpoints (O(log n)) on a cached array.
export interface DragRect { key: string; top: number; height: number }

export const DRAG_START_PX = 4;
export const LONG_PRESS_MS = 400;
export const LONG_PRESS_SLOP_PX = 8;
export const AUTOSCROLL_EDGE_PX = 56;
export const AUTOSCROLL_MAX_PX_S = 600;
export const AUTOSCROLL_RAMP_MS = 350;

/** Rects sorted by top, one per key (the cache the drag reads; built once per layout change, never per pointer move). */
export function sortRects(rects: readonly DragRect[]): DragRect[] {
  return rects.slice().sort((a, b) => a.top - b.top);
}

/**
 * Insertion slot (0..n) for a pointer at document-space `y`: the number of blocks whose vertical midpoint lies above the pointer.
 * Binary search; `rects` must be sorted by top.
 */
export function dropSlot(rects: readonly DragRect[], y: number): number {
  let lo = 0;
  let hi = rects.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rects[mid].top + rects[mid].height / 2 < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The document-space Y of the drop line for an insertion slot: the top of the block that will follow it, else the bottom of the last block. */
export function slotY(rects: readonly DragRect[], slot: number): number {
  if (rects.length === 0) return 0;
  if (slot <= 0) return rects[0].top;
  if (slot >= rects.length) return rects[rects.length - 1].top + rects[rects.length - 1].height;
  const prev = rects[slot - 1];
  return (prev.top + prev.height + rects[slot].top) / 2; // centred in the gap so the line never sits on a block edge
}

/** `slot` is an insertion position in the ORIGINAL order; move-section wants the final index after removing the dragged block first. */
export function toIndexForMove(from: number, slot: number): number {
  return slot > from ? slot - 1 : slot;
}

/** A drop onto either side of the dragged block itself changes nothing. */
export const isNoopDrop = (from: number, slot: number): boolean => slot === from || slot === from + 1;

/** Text of the drop label: "Move above Testimonials" / "Move below FAQ" (the neighbour the line is next to). */
export function dropTarget(order: readonly string[], rects: readonly DragRect[], slot: number): { neighbour: string; where: "above" | "below" } | null {
  if (!rects.length) return null;
  if (slot < rects.length) return { neighbour: rects[slot].key, where: "above" };
  return { neighbour: rects[rects.length - 1].key, where: "below" };
}

/** Pointer travelled far enough to count as a drag (4 px, Euclidean). */
export const dragStarted = (dx: number, dy: number, threshold = DRAG_START_PX): boolean => dx * dx + dy * dy >= threshold * threshold;

/**
 * Auto-scroll velocity in px/s (positive = down). Zero outside the edge bands; inside, quadratic ease-in by depth into the band, multiplied by a time ramp
 * since the pointer entered the band, and never above 600 px/s.
 */
export function autoScrollSpeed(pointerY: number, viewTop: number, viewBottom: number, msInBand: number, edge = AUTOSCROLL_EDGE_PX, max = AUTOSCROLL_MAX_PX_S): number {
  const fromTop = pointerY - viewTop;
  const fromBottom = viewBottom - pointerY;
  let depth = 0;
  let dir = 0;
  if (fromTop < edge) { depth = (edge - fromTop) / edge; dir = -1; }
  else if (fromBottom < edge) { depth = (edge - fromBottom) / edge; dir = 1; }
  if (dir === 0) return 0;
  const d = Math.max(0, Math.min(1, depth));
  const ramp = Math.max(0, Math.min(1, msInBand / AUTOSCROLL_RAMP_MS));
  return dir * Math.min(max, max * d * d * (0.25 + 0.75 * ramp));
}

/** Clamp a scroll target to the document. */
export const clampScroll = (y: number, docHeight: number, viewH: number): number => Math.max(0, Math.min(Math.max(0, docHeight - viewH), y));

/** Row order of a pointer-engine reorder (outline above ~30 rows): slot from a pointer Y over rows of equal `rowH` starting at `top`. */
export function rowSlot(y: number, top: number, rowH: number, n: number): number {
  return Math.max(0, Math.min(n, Math.round((y - top) / rowH)));
}
