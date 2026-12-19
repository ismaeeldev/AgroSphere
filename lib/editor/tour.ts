// 17.16 section 6 #1: the first-run tour. Pure state (steps, "seen" storage). NOTE (documented deviation from "seen stored per user on the server"): the platform has no
// per-user preference store besides the dashboard theme cookie, and 17.16 forbids a new table, so "seen" is kept per user id in localStorage (try/catch, never required).
import type { StringId } from "./strings";

export interface TourStep { id: string; title: StringId; body: StringId; /** CSS selector of the element the popover points at (the popover centres when it is missing). */ target: string }
export const TOUR_STEPS: readonly TourStep[] = [
  { id: "text", title: "tour.1.title", body: "tour.1.body", target: '[data-testid="editor-canvas"]' },
  { id: "drag", title: "tour.2.title", body: "tour.2.body", target: '[data-tab="outline"]' },
  { id: "colour", title: "tour.3.title", body: "tour.3.body", target: '[data-tab="brand"]' },
  { id: "phone", title: "tour.4.title", body: "tour.4.body", target: '[data-testid="device-switcher"]' },
  { id: "publish", title: "tour.5.title", body: "tour.5.body", target: '[data-testid="editor-publish"]' },
];

export const tourSeenKey = (userId: string): string => `agro.editor.tour.seen:${userId}`;

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
export function hasSeenTour(storage: StorageLike | null, userId: string): boolean {
  try { return storage?.getItem(tourSeenKey(userId)) === "1"; } catch { return true; } // unreadable storage: never nag
}
export function markTourSeen(storage: StorageLike | null, userId: string): void {
  try { storage?.setItem(tourSeenKey(userId), "1"); } catch { /* storage unavailable: the tour may show again, which is harmless */ }
}

export type TourAction = "next" | "back" | "skip";
/** Next step index, or null when the tour is over (Next on the last step, or Skip). */
export function stepAfter(index: number, action: TourAction, total: number = TOUR_STEPS.length): number | null {
  if (action === "skip") return null;
  if (action === "back") return Math.max(0, index - 1);
  return index + 1 >= total ? null : index + 1;
}

/** `?tour=0` (tests, support links) switches the first-run tour off for this load; the Help menu can still open it. */
export function tourSuppressed(search: string): boolean {
  try { return new URLSearchParams(search).get("tour") === "0"; } catch { return false; }
}
