// Module 17.3 step 5: pure geometry for the canvas. No DOM, no React: unit-tested (tests/module17-editor/fr-m17-editor-canvas.test.mts).
// Coordinates: the storefront bridge reports rects in DOCUMENT coordinates of the iframe (CSS px, unscaled). The iframe is rendered at the device width
// and shown through a CSS transform scale `s` (Fit / 100 %), so a rect lands in the editor at ((left) * s, (top - scrollY) * s) relative to the frame box.
// The overlay is drawn in the EDITOR document (never inside the storefront), above the iframe, by writing transforms from a cached rects object.
import type { RectsPayload } from "@/lib/cms/editor-protocol";
import type { Zoom } from "@/stores/editorStore";

export const MIN_SCALE = 0.1;
export const MIN_FRAME_HEIGHT = 480;
export const CHIP_HEIGHT = 22;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Scale of the device frame. `fit` shrinks a frame that is wider than the space (never enlarges); `100` is always 1. */
export function fitScale(availWidth: number, deviceWidth: number, zoom: Zoom): number {
  if (zoom === "75") return 0.75;
  if (zoom === "50") return 0.5;
  if (zoom === "100" || !(availWidth > 0) || !(deviceWidth > 0)) return 1;
  return Math.max(MIN_SCALE, Math.min(1, availWidth / deviceWidth));
}

/** Unscaled iframe height so the scaled frame fills the available height (the page scrolls INSIDE the iframe, never the editor). */
export function frameHeight(availHeight: number, scale: number): number {
  if (!(availHeight > 0) || !(scale > 0)) return MIN_FRAME_HEIGHT;
  return Math.max(MIN_FRAME_HEIGHT, Math.floor(availHeight / scale));
}

/** Document-space rect -> box in the (scaled) frame box of the editor. */
export function toBox(r: { left: number; top: number; width: number; height: number }, scrollY: number, scale: number): Box {
  return { x: r.left * scale, y: (r.top - scrollY) * scale, w: r.width * scale, h: r.height * scale };
}

export function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** True when any part of the box is inside a (0,0,w,h) viewport. Off-screen blocks are not drawn (17.16 section 7: no work for off-screen blocks). */
export function isVisible(b: Box, viewW: number, viewH: number): boolean {
  return b.w > 0 && b.h > 0 && b.x < viewW && b.y < viewH && b.x + b.w > 0 && b.y + b.h > 0;
}

/** Chip position: above the box, flipped below when there is no room above. Always clamped inside the frame box horizontally. */
export function chipPlacement(box: Box, viewW: number, viewH: number, chipW: number, chipH = CHIP_HEIGHT): { x: number; y: number } {
  let y = box.y - chipH;
  if (y < 2) y = Math.min(box.y + box.h + 2, viewH - chipH - 2);
  if (box.y < 2 && box.y + box.h > viewH) y = 4; // a box taller than the view: pin the chip to the top edge
  const x = Math.max(2, Math.min(box.x, Math.max(2, viewW - chipW - 2)));
  return { x, y: Math.max(2, y) };
}

export type SelectionTarget = { kind: "section"; key: string; field?: string } | { kind: "locked"; locked: string } | null;

export interface OverlayModel {
  selection: Box | null;
  /** "field" when the box is the selected field's rect, "block" for a section, "locked" for a live region. */
  selectionKind: "field" | "block" | "locked" | null;
  hover: Box | null;
  locked: { kind: string; box: Box }[];
}

/** Everything the painter needs for one frame, computed from the cached rects only (no DOM reads). */
export function computeOverlay(rects: RectsPayload | null, scrollY: number, scale: number, sel: SelectionTarget, hoverKey: string | null, viewW: number, viewH: number, pageKey?: string): OverlayModel {
  const out: OverlayModel = { selection: null, selectionKind: null, hover: null, locked: [] };
  if (!rects) return out;
  // Bug hunt 1 (C-01): after a page switch the cached rects still belong to the previous page until the new frame reports; never draw them on the new page.
  if (pageKey !== undefined && rects.pageKey !== pageKey) return out;
  const vis = (b: Box) => isVisible(b, viewW, viewH);
  for (const l of rects.locked) {
    const box = toBox(l, scrollY, scale);
    if (vis(box)) out.locked.push({ kind: l.locked, box });
  }
  const block = (key: string): Box | null => {
    const b = rects.blocks.find((x) => x.sectionKey === key);
    return b ? toBox(b, scrollY, scale) : null;
  };
  if (sel?.kind === "section") {
    const f = sel.field && rects.field && rects.field.sectionKey === sel.key && rects.field.field === sel.field ? toBox(rects.field, scrollY, scale) : null;
    const box = f ?? block(sel.key);
    if (box && vis(box)) {
      out.selection = box;
      out.selectionKind = f ? "field" : "block";
    }
  } else if (sel?.kind === "locked") {
    const l = rects.locked.find((x) => x.locked === sel.locked);
    if (l) {
      const box = toBox(l, scrollY, scale);
      if (vis(box)) {
        out.selection = box;
        out.selectionKind = "locked";
      }
    }
  }
  if (hoverKey && !(sel?.kind === "section" && sel.key === hoverKey && !sel.field)) {
    const box = block(hoverKey);
    if (box && vis(box)) out.hover = box;
  }
  return out;
}

/** ArrowUp / ArrowDown in the canvas: the neighbouring section in page order (first/last when nothing is selected, clamped at the ends). */
export function neighbourSection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null;
  const i = current ? order.indexOf(current) : -1;
  if (i < 0) return dir === 1 ? order[0] : order[order.length - 1];
  return order[Math.max(0, Math.min(order.length - 1, i + dir))];
}
