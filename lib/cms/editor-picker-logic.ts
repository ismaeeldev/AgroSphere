// Module 17.4 (B2 gaps 5 and 6): pure helpers of the link picker (searchable product / category lists, keyboard navigation, hidden-page warning). No React, no DOM.
import { PAGE_PATHS } from "./page-paths";

export const PICKER_DEBOUNCE_MS = 250;
export const PICKER_LIMIT = 20; // the routes return at most 20 rows

export type PickerKind = "product" | "category";
export interface PickerItem { id: string; name: string }

export const pickerUrl = (kind: PickerKind, q: string): string => `/api/dashboard/editor/${kind === "product" ? "products" : "categories"}?q=${encodeURIComponent(q.trim().slice(0, 80))}`;

/** Normalise a route answer into at most 20 {id, name} rows (anything malformed is dropped). */
export function toPickerItems(kind: PickerKind, body: unknown): PickerItem[] {
  const list = (body as Record<string, unknown> | null)?.[kind === "product" ? "products" : "categories"];
  if (!Array.isArray(list)) return [];
  const out: PickerItem[] = [];
  for (const r of list) {
    const id = (r as { id?: unknown })?.id;
    const name = (r as { name?: unknown })?.name;
    if (typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && typeof name === "string") out.push({ id, name: name.slice(0, 120) });
    if (out.length >= PICKER_LIMIT) break;
  }
  return out;
}

/** Listbox keyboard model: Down / Up move (wrapping), Home / End jump; -1 = nothing active (input has the focus). Returns null for keys that are not navigation. */
export function navigate(active: number, key: string, count: number): number | null {
  if (count <= 0) return key === "ArrowDown" || key === "ArrowUp" ? -1 : null;
  switch (key) {
    case "ArrowDown":
      return active < 0 || active >= count - 1 ? 0 : active + 1;
    case "ArrowUp":
      return active <= 0 ? count - 1 : active - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** True when `pageKey` is a real page the tenant turned off. */
export function isPageHidden(disabled: readonly string[] | null, pageKey: string): boolean {
  return !!disabled && Object.prototype.hasOwnProperty.call(PAGE_PATHS, pageKey) && disabled.includes(pageKey);
}

export function toDisabledPages(body: unknown): string[] {
  const d = (body as { disabled?: unknown } | null)?.disabled;
  return Array.isArray(d) ? d.filter((x): x is string => typeof x === "string" && /^[a-z0-9-]{1,40}$/.test(x)).slice(0, 50) : [];
}
