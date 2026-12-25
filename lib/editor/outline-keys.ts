// Module 17.6: the Outline's keyboard model as a pure function (role="tree", roving tabindex, 17.16 section 8.1) plus the row virtualisation window.
// The component maps the returned action onto the store; the unit tests exercise every key without a DOM.
export type OutlineAction =
  | { t: "focus"; index: number }
  | { t: "move"; delta: -1 | 1 }
  | { t: "select" }
  | { t: "rename" }
  | { t: "delete" }
  | { t: "menu" }
  /** 17.6: ArrowRight opens a row's list items (only when it has some), ArrowLeft closes them (the component decides what applies). */
  | { t: "expand" }
  | { t: "collapse" }
  | { t: "none" };

export interface KeyLike { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }

/** `index` = the focused row, `n` = row count. Alt+Arrow moves the row (WCAG 2.5.7 alternative to dragging); plain arrows move focus. */
export function outlineKeyAction(e: KeyLike, index: number, n: number): OutlineAction {
  if (n <= 0) return { t: "none" };
  if (e.ctrlKey || e.metaKey) return { t: "none" };
  if (e.altKey) {
    if (e.key === "ArrowUp") return index > 0 ? { t: "move", delta: -1 } : { t: "none" };
    if (e.key === "ArrowDown") return index < n - 1 ? { t: "move", delta: 1 } : { t: "none" };
    return { t: "none" };
  }
  switch (e.key) {
    case "ArrowDown": return { t: "focus", index: Math.min(n - 1, index + 1) };
    case "ArrowUp": return { t: "focus", index: Math.max(0, index - 1) };
    case "Home": return { t: "focus", index: 0 };
    case "End": return { t: "focus", index: n - 1 };
    case "ArrowRight": return { t: "expand" };
    case "ArrowLeft": return { t: "collapse" };
    case "Enter":
    case " ": return { t: "select" };
    case "F2": return { t: "rename" };
    case "Delete":
    case "Backspace": return { t: "delete" };
    case "ContextMenu": return { t: "menu" };
    case "F10": return e.shiftKey ? { t: "menu" } : { t: "none" };
    default: return { t: "none" };
  }
}

export const VIRTUALISE_ABOVE = 40;
export const REORDER_GROUP_MAX = 30;
export const ROW_H = 44;

/** Which row indexes to render for a scroll container (fixed row height). Below the threshold every row renders. */
export function windowRange(n: number, scrollTop: number, viewH: number, rowH = ROW_H, overscan = 6): { start: number; end: number; virtual: boolean } {
  if (n <= VIRTUALISE_ABOVE) return { start: 0, end: n, virtual: false };
  const start = Math.max(0, Math.floor(scrollTop / rowH) - overscan);
  const end = Math.min(n, Math.ceil((scrollTop + viewH) / rowH) + overscan);
  return { start, end, virtual: true };
}

/** Which reorder engine the Outline uses for `n` rows. */
export const outlineEngine = (n: number): "reorder" | "pointer" => (n <= REORDER_GROUP_MAX ? "reorder" : "pointer");

/** Where focus goes after deleting row `index` of `n` (17.16 section 8.5: the next row, the previous when it was the last). */
export const focusAfterDelete = (index: number, n: number): number => (n <= 1 ? -1 : index >= n - 1 ? index - 1 : index);
