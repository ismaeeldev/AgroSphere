// Module 17.4 (B3 item 2): where the item control cluster sits relative to ITS item box. The cluster is always OUTSIDE the item box, so it can never
// cover the item's own text: above-right in the gutter, flipped below when the item is near the frame top, then the left gutter, and only when the
// item fills the frame (no room anywhere) does it fall back to a clamped position inside the item's top-right corner. Pure; box coordinates in px.
export interface Rect { x: number; y: number; w: number; h: number }
export type Placement = { x: number; y: number; side: "above" | "below" | "left" | "inside" };

export const CLUSTER_GAP = 3;
export const FRAME_PAD = 4;

/** Sibling items of the same list (box coordinates). The cluster goes into the gap on the side that has a neighbouring item (the neighbour's padding absorbs it); a FIRST row item
 *  prefers the side facing the next row, so the cluster never lands on the section heading above the list. */
export function neighbourSides(item: Rect, siblings: readonly Rect[]): { above: boolean; below: boolean } {
  const overlapsX = (o: Rect) => o.x < item.x + item.w - 1 && o.x + o.w > item.x + 1;
  return {
    above: siblings.some((o) => o !== item && overlapsX(o) && o.y + o.h <= item.y + 2),
    below: siblings.some((o) => o !== item && overlapsX(o) && o.y >= item.y + item.h - 2),
  };
}

export function placeItemControls(item: Rect, cluster: { w: number; h: number }, view: { w: number; h: number }, sides: { above: boolean; below: boolean } = { above: true, below: false }): Placement {
  const maxX = Math.max(FRAME_PAD, view.w - cluster.w - FRAME_PAD);
  const maxY = Math.max(FRAME_PAD, view.h - cluster.h - FRAME_PAD);
  const clampX = (x: number) => Math.max(FRAME_PAD, Math.min(maxX, x));
  const right = clampX(item.x + item.w - cluster.w);
  const above = item.y - cluster.h - CLUSTER_GAP;
  const below = item.y + item.h + CLUSTER_GAP;
  const belowFirst = !sides.above && sides.below;
  if (belowFirst && below <= maxY) return { x: right, y: below, side: "below" };
  if (above >= FRAME_PAD) return { x: right, y: above, side: "above" };
  if (below <= maxY) return { x: right, y: below, side: "below" };
  const left = item.x - cluster.w - CLUSTER_GAP;
  if (left >= FRAME_PAD) return { x: left, y: Math.max(FRAME_PAD, Math.min(maxY, item.y)), side: "left" };
  return { x: right, y: Math.max(FRAME_PAD, Math.min(maxY, item.y + FRAME_PAD)), side: "inside" };
}
