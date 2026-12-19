"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { canvasLink, frameScrollY } from "@/lib/editor/canvas-link";
import { neighbourSides, placeItemControls } from "@/lib/editor/item-controls-placement";
import { toBox } from "@/lib/editor/canvas-geometry";
import { getSectionSpec } from "@/lib/cms/blocks/registry";
import type { PageKey } from "@/lib/cms/shared";
import { addItemOp } from "@/lib/editor/list-items";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import type { LayoutOp } from "@/lib/editor/layout-commands";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { cn } from "@/lib/utils";

// Module 17.4 (B2 gap 2): add / remove / reorder the items of a list ON THE CANVAS. The bridge reports the rect of every list item root (data-cms-item) of the
// SELECTED section (rects.items); this layer draws a small control cluster on each of them in the editor document, above the iframe (never inside the
// storefront), positioned imperatively from the same cached rects as every other overlay (notifyPainted: no React render per scroll frame). Every button
// dispatches the layout commands (add-item = a real BLANK item, remove-item, remove-item, move-item), so Undo, autosave and the save status all work; the caps come from the registry
// list (max items) and at least one item is kept. The preview is refreshed once the change has been saved (the canvas renders the saved draft).
type Item = { list: string; index: number };
const itemKey = (i: Item) => `${i.list}:${i.index}`;
const sigOf = (items: readonly Item[]) => items.map(itemKey).join("|");

export function ItemControls() {
  const selection = useEditorStore((s) => s.selection);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const [items, setItems] = useState<Item[]>([]);
  const refs = useRef(new Map<string, HTMLDivElement>());
  const lastSig = useRef("");

  // follow the cached rects: re-render only when the SET of items changes; positions are written imperatively
  useEffect(() => {
    const place = () => {
      const r = canvasLink.rects;
      const st = useEditorStore.getState();
      const list = r && st.selection ? r.items?.filter((x) => x.sectionKey === st.selection) ?? [] : [];
      const sig = sigOf(list);
      if (sig !== lastSig.current) {
        lastSig.current = sig;
        setItems(list.map((x) => ({ list: x.list, index: x.index })));
      }
      const v = canvasLink.view;
      const sy = frameScrollY();
      for (const it of list) {
        const el = refs.current.get(itemKey(it));
        if (!el) continue;
        const b = toBox(it, sy, v.scale);
        if (v.boxW <= 0 || b.y + b.h < 0 || b.y > v.boxH) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
          continue;
        }
        const w = el.offsetWidth || 120;
        const mates = list.filter((x) => x.list === it.list).map((x) => toBox(x, sy, v.scale));
        const pl = placeItemControls(b, { w, h: el.offsetHeight || 32 }, { w: v.boxW, h: v.boxH }, neighbourSides(b, mates));
        const x = pl.x;
        const y = pl.y;
        el.dataset.side = pl.side;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.opacity = "1";
        el.style.pointerEvents = "auto";
      }
    };
    canvasLink.painters.add(place);
    place();
    return () => { canvasLink.painters.delete(place); };
  }, [selection]);
  // after the controls mount, position them without waiting for the next paint
  useEffect(() => { for (const fn of canvasLink.painters) fn(); }, [items]);

  // After an item change has been saved, refresh the preview (it renders the saved draft). Undo / redo of an item step does the same.
  useEffect(() => {
    let pending = false;
    return useEditorStore.subscribe((s, prev) => {
      if (s.past !== prev.past || s.future !== prev.future) {
        const l = [s.past[s.past.length - 1]?.label, s.future[s.future.length - 1]?.label, prev.past[prev.past.length - 1]?.label];
        if (l.some((x) => x?.startsWith("items:")) && (s.past.length !== prev.past.length || s.future.length !== prev.future.length)) pending = true;
      }
      if (pending && s.saveStatus === "saved" && !s.dirty) { pending = false; s.requestCanvasRefresh(); }
    });
  }, []);

  if (!selection || readOnly || items.length === 0) return null;
  const spec = getSectionSpec(pageKey, selection);
  const dispatchOp = (op: LayoutOp | { op: "remove-item"; key: string; list: string; index: number } | { op: "move-item"; key: string; list: string; from: number; to: number }) =>
    useEditorStore.getState().dispatch({ type: "layout", op });

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }} data-testid="item-controls">
      {items.map((it) => {
        const ls = spec?.lists.find((l) => l.key === it.list);
        if (!ls) return null;
        const mates = items.filter((x) => x.list === it.list).sort((a, b) => a.index - b.index);
        const pos = mates.findIndex((x) => x.index === it.index);
        const atMax = mates.length >= ls.max;
        const atMin = mates.length <= 1;
        const name = ls.itemLabel;
        const n = it.index + 1;
        const announce = useEditorStore.getState().announce;
        const btn = "grid size-7 place-items-center rounded-md border bg-card text-foreground shadow-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40";
        return (
          <div
            key={itemKey(it)}
            ref={(el) => { if (el) refs.current.set(itemKey(it), el); else refs.current.delete(itemKey(it)); }}
            role="group"
            aria-label={t("items.group", { item: name, n })}
            data-testid="item-control"
            data-item={itemKey(it)}
            className="absolute left-0 top-0 flex items-center gap-0.5 rounded-full border bg-card p-0.5 opacity-0 shadow-[var(--ed-shadow-2)] [&_button]:rounded-full"
          >
            <button type="button" aria-label={t("items.moveUp", { item: name, n })} title={t("items.moveUp", { item: name, n })} disabled={pos <= 0} className={cn(btn, FOCUS_RING)}
              onClick={() => { if (dispatchOp({ op: "move-item", key: selection, list: it.list, from: it.index, to: mates[pos - 1].index })) announce(t("items.moved", { item: name, n: mates[pos - 1].index + 1 })); }}>
              <ArrowUp className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label={t("items.moveDown", { item: name, n })} title={t("items.moveDown", { item: name, n })} disabled={pos < 0 || pos >= mates.length - 1} className={cn(btn, FOCUS_RING)}
              onClick={() => { if (dispatchOp({ op: "move-item", key: selection, list: it.list, from: it.index, to: mates[pos + 1].index })) announce(t("items.moved", { item: name, n: mates[pos + 1].index + 1 })); }}>
              <ArrowDown className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label={t("items.add", { item: name.toLowerCase() })} title={atMax ? t("items.max", { n: ls.max }) : t("items.add", { item: name.toLowerCase() })} aria-disabled={atMax || undefined} disabled={atMax} className={cn(btn, FOCUS_RING)}
              onClick={() => { if (dispatchOp(addItemOp(selection, ls, it.index + 1))) announce(t("items.added", { item: name, n: n + 1 })); }}>
              <Plus className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label={t("items.remove", { item: name, n })} title={atMin ? t("items.min") : t("items.remove", { item: name, n })} disabled={atMin} className={cn(btn, FOCUS_RING, "text-destructive")}
              onClick={() => { if (dispatchOp({ op: "remove-item", key: selection, list: it.list, index: it.index })) announce(t("items.removed", { item: name, n })); }}>
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
