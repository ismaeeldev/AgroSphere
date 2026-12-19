// Module 17.5: pure helpers for image editing in the editor (no React, no DOM, no network): focal-point keyboard math, aspect presets,
// floating toolbar placement, alt-text rules and the missing-alt nudge. Unit-tested in tests/module17-editor/fr-m17-editor-image.test.mts.
import type { Box } from "@/lib/editor/canvas-geometry";
import type { EditorDoc } from "@/lib/editor/commands";

export const ALT_MAX = 125;
export const ASPECT_PRESETS = ["auto", "16:9", "4:3", "1:1", "3:4"] as const;
export type AspectPreset = (typeof ASPECT_PRESETS)[number];
export const DEFAULT_FOCAL = { x: 0.5, y: 0.5 } as const;

export const IMAGE_FIELD = "image";
export const altFieldOf = (field: string) => `${field}Alt`;
export const decorativeFieldOf = (field: string) => `${field}Decorative`;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Arrow keys move the focal point 1 % (Shift: 10 %). Returns null for any other key. Result is clamped to 0..1 and rounded to 0.1 %. */
export function stepFocal(focal: { x: number; y: number }, key: string, shift: boolean): { x: number; y: number } | null {
  const step = shift ? 0.1 : 0.01;
  let { x, y } = focal;
  if (key === "ArrowLeft") x -= step;
  else if (key === "ArrowRight") x += step;
  else if (key === "ArrowUp") y -= step;
  else if (key === "ArrowDown") y += step;
  else return null;
  return { x: round3(clamp01(x)), y: round3(clamp01(y)) };
}

/** Pointer position inside the preview rectangle -> focal point (0..1). A zero-size rectangle yields the centre. */
export function focalFromPointer(px: number, py: number, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number } {
  if (!(rect.width > 0) || !(rect.height > 0)) return { ...DEFAULT_FOCAL };
  return { x: round3(clamp01((px - rect.left) / rect.width)), y: round3(clamp01((py - rect.top) / rect.height)) };
}

/** "Focal point: 42 % across, 60 % down" numbers for the visible readout. */
export const focalPercent = (f: { x: number; y: number }) => ({ x: Math.round(clamp01(f.x) * 100), y: Math.round(clamp01(f.y) * 100) });

/** CSS aspect-ratio value for a preset ("auto" -> undefined). */
export function aspectRatioOf(a: AspectPreset | string | undefined): string | undefined {
  if (!a || a === "auto") return undefined;
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(a);
  return m ? `${m[1]} / ${m[2]}` : undefined;
}

export const TOOLBAR_GAP = 6;
/** Floating toolbar position: above the image, flipped below when there is no room, clamped inside the frame box; never leaves the view. */
export function toolbarPlacement(box: Box, viewW: number, viewH: number, tw: number, th: number): { x: number; y: number } {
  let y = box.y - th - TOOLBAR_GAP;
  if (y < 2) y = box.y + box.h + TOOLBAR_GAP;
  if (y + th > viewH - 2) y = Math.max(2, Math.min(box.y + TOOLBAR_GAP, viewH - th - 2)); // image fills the view: float inside its top edge
  const x = Math.max(2, Math.min(box.x + box.w / 2 - tw / 2, Math.max(2, viewW - tw - 2)));
  return { x, y: Math.max(2, y) };
}

export function altRemaining(alt: string): number {
  return ALT_MAX - alt.length;
}

/** Section keys whose image has no description and is not marked decorative (non-blocking nudge in the Outline). */
export function sectionsMissingAlt(doc: EditorDoc, field: string = IMAGE_FIELD): string[] {
  return doc.order.filter((k) => {
    const f = doc.fields[k];
    if (!f || !f[field]) return false;
    if (f[decorativeFieldOf(field)] === "1") return false;
    return (f[altFieldOf(field)] ?? "").trim() === "";
  });
}
