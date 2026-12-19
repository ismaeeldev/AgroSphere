// Module 17.6: the pure logic behind the Inspector's list-item editor (ListItemEditor.tsx). No React, no DOM, no network.
// A list item lives in the document as flat fields `list:<list>:<index>:<field>`; the structural operations are the existing layout ops
// (move-item / duplicate-item / remove-item) plus add-item, so Undo, autosave and the live region work unchanged.
import type { ListSpec } from "@/lib/cms/shared";
import type { LayoutOp } from "./layout-commands";

export type ListItem = Record<string, string>;

/** Items of `list` in the flat field map, in stored order (an item exists when any of its fields is present). */
export function readItems(fields: Record<string, string> | undefined, spec: Pick<ListSpec, "key" | "fields" | "max">): ListItem[] {
  const f = fields ?? {};
  const items: ListItem[] = [];
  for (let i = 0; i < spec.max; i++) {
    if (!spec.fields.some((lf) => `list:${spec.key}:${i}:${lf.key}` in f)) break;
    const it: ListItem = {};
    for (const lf of spec.fields) it[lf.key] = f[`list:${spec.key}:${i}:${lf.key}`] ?? "";
    items.push(it);
  }
  return items;
}

/** An icon field must name an icon from the list (parseSectionInput), so a blank item starts with this neutral one. */
export const BLANK_ICON = "TrendingUp";
export const itemFieldName = (list: string, index: number, field: string): string => `list:${list}:${index}:${field}`;

export const canAddItem = (count: number, spec: Pick<ListSpec, "max">): boolean => count < spec.max;

/** The op that appends one blank item (refused by the planner at the cap). */
export function addItemOp(key: string, spec: Pick<ListSpec, "key" | "fields" | "max">, index?: number): LayoutOp {
  const values: Record<string, string> = {};
  for (const f of spec.fields) if (f.kind === "icon") values[f.key] = BLANK_ICON;
  return { op: "add-item", key, list: spec.key, max: spec.max, fields: spec.fields.map((f) => f.key), ...(Object.keys(values).length ? { values } : {}), ...(index === undefined ? {} : { index }) };
}
export const removeItemOp = (key: string, list: string, index: number): LayoutOp => ({ op: "remove-item", key, list, index });
export const duplicateItemOp = (key: string, spec: Pick<ListSpec, "key" | "max">, index: number): LayoutOp => ({ op: "duplicate-item", key, list: spec.key, index, max: spec.max });
export const moveItemOp = (key: string, list: string, from: number, to: number): LayoutOp => ({ op: "move-item", key, list, from, to });

/** Alt+ArrowUp / Alt+ArrowDown (the non-drag way to reorder): the new index, or null at an edge / for other keys. */
export function altMoveTarget(index: number, key: string, count: number): number | null {
  const to = key === "ArrowUp" ? index - 1 : key === "ArrowDown" ? index + 1 : null;
  return to === null || to < 0 || to >= count ? null : to;
}

/** A short row title: the first non-empty text value of the item, else "<ItemLabel> <n>". */
export function itemTitle(spec: Pick<ListSpec, "itemLabel" | "fields">, item: ListItem, index: number): string {
  for (const f of spec.fields) {
    if (f.kind !== "text" && f.kind !== "textarea") continue;
    const v = (item[f.key] ?? "").trim();
    if (v) return v.length > 40 ? `${v.slice(0, 39)}…` : v;
  }
  return `${spec.itemLabel} ${index + 1}`;
}

/** Drag-reorder target from the pointer's Y inside the rows (row midpoints); pure so it is testable. */
export function dropIndexFromY(y: number, mids: readonly number[]): number {
  let i = 0;
  while (i < mids.length && y > mids[i]) i++;
  return Math.min(i, Math.max(0, mids.length - 1));
}
