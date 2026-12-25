"use client";

import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, GripVertical, MoreHorizontal, Plus } from "lucide-react";
import { canvasLink, frameScrollY } from "@/lib/editor/canvas-link";
import { toBox } from "@/lib/editor/canvas-geometry";
import { dropSlot, slotY } from "@/lib/editor/drag-math";
import { canDuplicate } from "@/lib/editor/layout-commands";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { DeleteDialog } from "../EditorDialogs";
import { DragLayer, dragBus } from "./DragLayer";
import { SectionMenu } from "./SectionMenu";
import { confirmDelete, copySelected, duplicateBlock, hideBlock, moveBlock, nameOf, pasteBlock, renameBlock, requestDelete } from "./section-actions";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6 canvas-side layer, mounted once inside the Canvas box: confirm dialogs (delete 12-13, core refused 14), the section toolbar with its drag
// grip, ONE reusable "+" insertion bar that follows the pointer between sections, the right-click menu, Ctrl/Cmd+C / V / Delete, and the preview refresh
// after a layout change was saved. Positions are written imperatively from the Canvas's cached rects (notifyPainted); nothing re-renders per pointer move.

const isTyping = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null;
  if (!e || !("closest" in e)) return false;
  return !!e.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="tree"], [role="menu"], [role="dialog"], [role="alertdialog"]');
};

export function SectionLayer() {
  const selection = useEditorStore((s) => s.selection);
  const field = useEditorStore((s) => s.field);
  const doc = useEditorStore((s) => s.doc);
  const pageKey = useEditorStore((s) => s.pageKey);
  const readOnly = useEditorStore((s) => s.readOnly);
  const deleteKey = useSectionUi((s) => s.deleteKey);
  const refuseKey = useSectionUi((s) => s.refuseKey);
  const renameKey = useSectionUi((s) => s.renameKey);
  const tb = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barSlot = useRef(-1);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attached = useRef<Document | null>(null);
  const detach = useRef<(() => void) | null>(null);

  // ---- position the toolbar from the cached rects (called after every Canvas paint) ----
  useEffect(() => {
    const place = () => {
      const el = tb.current;
      if (!el) return;
      const st = useEditorStore.getState();
      const r = canvasLink.rects?.blocks.find((b) => b.sectionKey === st.selection);
      const v = canvasLink.view;
      if (!r || st.field !== null || !st.selection || v.boxW <= 0) { el.style.opacity = "0"; el.style.pointerEvents = "none"; return; }
      const b = toBox(r, frameScrollY(), v.scale);
      if (b.y + b.h < 0 || b.y > v.boxH) { el.style.opacity = "0"; el.style.pointerEvents = "none"; return; }
      const w = el.offsetWidth || 220;
      el.style.transform = `translate(${Math.max(4, Math.min(v.boxW - w - 4, b.x + b.w - w - 6)).toFixed(1)}px, ${Math.max(4, b.y + 6).toFixed(1)}px)`;
      el.style.opacity = "1";
      el.style.pointerEvents = "auto";
      attach();
    };
    // ---- the insertion bar + right-click menu live on the iframe's own document (same origin) ----
    const attach = () => {
      let doc: Document | null = null;
      try { doc = canvasLink.frame?.contentDocument ?? null; } catch { doc = null; }
      if (!doc || attached.current === doc) return;
      detach.current?.();
      attached.current = doc;
      const hideBar = () => { if (bar.current) { bar.current.style.opacity = "0"; bar.current.style.pointerEvents = "none"; } barSlot.current = -1; };
      const move = (e: MouseEvent) => {
        const st = useEditorStore.getState();
        const el = bar.current;
        const rects = canvasLink.rects?.blocks;
        if (!el || !rects || st.readOnly || useSectionUi.getState().dragging) return;
        const sorted = rects.filter((b) => st.doc.order.includes(b.sectionKey)).map((b) => ({ key: b.sectionKey, top: b.top, height: b.height })).sort((a, b) => a.top - b.top);
        if (!sorted.length) return hideBar();
        const y = e.clientY + frameScrollY();
        const v = canvasLink.view;
        const slot = dropSlot(sorted, y);
        const lineY = slotY(sorted, slot);
        if (Math.abs(lineY - y) > 18 / (v.scale || 1)) { if (!hideTimer.current) hideTimer.current = setTimeout(() => { hideTimer.current = null; hideBar(); }, 260); return; }
        if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
        barSlot.current = slot;
        el.style.transform = `translate(0px, ${((lineY - frameScrollY()) * v.scale - 14).toFixed(1)}px)`;
        el.style.opacity = "1";
        el.style.pointerEvents = "auto";
      };
      const ctx = (e: MouseEvent) => {
        const st = useEditorStore.getState();
        const y = e.clientY + frameScrollY();
        const hit = canvasLink.rects?.blocks.find((b) => st.doc.order.includes(b.sectionKey) && y >= b.top && y < b.top + b.height);
        if (!hit) return; // the native menu stays on the page background
        e.preventDefault();
        st.select(hit.sectionKey);
        const fr = canvasLink.frame?.getBoundingClientRect();
        const sc = canvasLink.view.scale || 1;
        useSectionUi.getState().set({ menu: { key: hit.sectionKey, x: (fr?.left ?? 0) + e.clientX * sc, y: (fr?.top ?? 0) + e.clientY * sc } });
      };
      doc.addEventListener("mousemove", move, { passive: true });
      doc.addEventListener("contextmenu", ctx);
      detach.current = () => { doc.removeEventListener("mousemove", move); doc.removeEventListener("contextmenu", ctx); };
    };
    canvasLink.painters.add(place);
    place();
    return () => { canvasLink.painters.delete(place); detach.current?.(); detach.current = null; attached.current = null; if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, []);

  useEffect(() => { // re-place when the selection changes (the Canvas paints on selection too, this covers a missed frame)
    const id = requestAnimationFrame(() => canvasLink.painters.forEach((fn) => fn()));
    return () => cancelAnimationFrame(id);
  }, [selection, field]);

  // ---- keyboard: Delete, Ctrl/Cmd+C, Ctrl/Cmd+V (never while typing, never with a text selection for copy) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.defaultPrevented) return;
      const st = useEditorStore.getState();
      if (st.readOnly || st.sessionEnded) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === "Delete" || e.key === "Backspace") && !mod && st.selection && st.field === null) { e.preventDefault(); requestDelete(st.selection); return; }
      if (mod && !e.altKey && (e.key === "c" || e.key === "C") && st.selection && !(window.getSelection()?.toString())) { if (copySelected(st.selection)) e.preventDefault(); return; }
      if (mod && !e.altKey && (e.key === "v" || e.key === "V")) { if (pasteBlock()) e.preventDefault(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- after a layout change has been saved, refresh the preview so the canvas shows the saved order (the preview renders the DRAFT) ----
  useEffect(() => {
    let pending = false;
    const sig = (d: typeof doc) => JSON.stringify([d.order, d.hidden, Object.keys(d.blocks ?? {}), d.removed ?? []]);
    let last = sig(useEditorStore.getState().doc);
    return useEditorStore.subscribe((s) => {
      const now = sig(s.doc);
      if (now !== last) { last = now; pending = true; }
      if (pending && s.saveStatus === "saved" && !s.dirty) { pending = false; s.requestCanvasRefresh(); }
    });
  }, []);

  const sel = selection && doc.order.includes(selection) ? selection : null;
  const i = sel ? doc.order.indexOf(sel) : -1;
  const hidden = sel ? doc.hidden.includes(sel) : false;
  return (
    <>
      <div aria-hidden={false} className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}>
        <div ref={tb} data-testid="section-toolbar" role="toolbar" aria-label={t("tb.section")} className="absolute left-0 top-0 flex items-center gap-0.5 rounded-full border bg-card p-0.5 opacity-0 shadow-[var(--ed-shadow-2)] [&_button]:rounded-full transition-opacity duration-150 motion-reduce:transition-none">
          <button
            type="button"
            data-testid="section-grip"
            aria-label={`${t("outline.drag")}: ${sel ? nameOf(sel) : ""}`}
            disabled={readOnly}
            onPointerDown={(e) => { if (sel && e.button === 0) { e.preventDefault(); dragBus.start?.({ kind: "move", key: sel }, e); } }}
            className={`${FOCUS_RING} inline-flex size-8 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground hover:bg-muted`}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
          <Button variant="ghost" size="icon-xs" className={FOCUS_RING} disabled={readOnly || i <= 0} aria-label={t("shell.outline.moveUp")} onClick={() => sel && moveBlock(sel, i - 1)}><ArrowUp className="size-3.5" aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon-xs" className={FOCUS_RING} disabled={readOnly || i < 0 || i === doc.order.length - 1} aria-label={t("shell.outline.moveDown")} onClick={() => sel && moveBlock(sel, i + 1)}><ArrowDown className="size-3.5" aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon-xs" className={FOCUS_RING} disabled={readOnly || !sel || !canDuplicate(doc, pageKey, sel).ok} aria-label={t("menu.duplicate")} onClick={() => sel && duplicateBlock(sel)}><Copy className="size-3.5" aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon-xs" className={FOCUS_RING} disabled={readOnly || !sel} aria-label={hidden ? t("shell.outline.show") : t("shell.outline.hide")} onClick={() => sel && hideBlock(sel, !hidden)}>{hidden ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}</Button>
          <Button variant="ghost" size="icon-xs" className={FOCUS_RING} disabled={!sel} aria-label={t("tb.more")} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (sel) useSectionUi.getState().set({ menu: { key: sel, x: r.left, y: r.bottom + 4 } }); }}><MoreHorizontal className="size-3.5" aria-hidden="true" /></Button>
        </div>
        <div ref={bar} data-testid="insertion-bar" className="absolute left-0 top-0 flex h-7 w-full items-center opacity-0 transition-opacity duration-150 motion-reduce:transition-none" style={{ pointerEvents: "none" }}>
          <div className="h-[2px] flex-1 rounded-full bg-primary/70" aria-hidden="true" />
          <button
            type="button"
            aria-label={t("lib.addHere")}
            onClick={() => {
              const slot = barSlot.current;
              if (slot < 0) return;
              useSectionUi.getState().set({ insertAt: slot });
              const s = useEditorStore.getState();
              s.setPanels({ leftOpen: true, leftTab: "add" });
              s.announce(t("lib.insertAt", { n: slot + 1 }));
            }}
            className={`${FOCUS_RING} pointer-events-auto mx-2 inline-flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md`}
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
          <div className="h-[2px] flex-1 rounded-full bg-primary/70" aria-hidden="true" />
        </div>
      </div>
      <SectionMenu />
      <DragLayer />
      <DeleteDialog
        open={deleteKey !== null}
        onOpenChange={(o) => { if (!o) useSectionUi.getState().set({ deleteKey: null }); }}
        onConfirm={() => { const k = deleteKey; useSectionUi.getState().set({ deleteKey: null }); if (k) { const next = confirmDelete(k); requestAnimationFrame(() => (next ? document.querySelector<HTMLElement>(`[data-outline-row="${next}"]`) : null)?.focus()); } }}
      />
      <ConfirmDialog
        open={refuseKey !== null}
        onOpenChange={(o) => { if (!o) useSectionUi.getState().set({ refuseKey: null }); }}
        title={t("delete.title")}
        description={t("delete.coreRefused")}
        cancelLabel={t("publish.cancel")}
        confirmLabel={t("delete.hide")}
        onConfirm={() => { const k = refuseKey; useSectionUi.getState().set({ refuseKey: null }); if (k) hideBlock(k, true); }}
      />
      <RenameBox renameKey={renameKey} />
    </>
  );
}

/** F2 / "Rename" from any entry point: one small modal-free input pinned to the top of the canvas box; Enter saves, Esc cancels (label <= 40). */
function RenameBox({ renameKey }: { renameKey: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (renameKey) { input.current?.focus(); input.current?.select(); } }, [renameKey]);
  if (!renameKey) return null;
  const close = () => useSectionUi.getState().set({ renameKey: null });
  return (
    <div className="absolute inset-x-0 top-2 mx-auto w-72 rounded-md border bg-card p-2 shadow-md" style={{ zIndex: "calc(var(--ed-z-overlay) + 2)" }}>
      <label className="mb-1 block text-xs text-muted-foreground" htmlFor="section-rename">{t("outline.rename")}</label>
      <input
        id="section-rename"
        ref={input}
        defaultValue={nameOf(renameKey)}
        maxLength={40}
        className={`${FOCUS_RING} h-9 w-full rounded-md border bg-background px-2 text-sm`}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
          if (e.key === "Enter") { e.preventDefault(); renameBlock(renameKey, (e.target as HTMLInputElement).value); close(); document.querySelector<HTMLElement>(`[data-outline-row="${renameKey}"]`)?.focus(); }
        }}
        onBlur={close}
      />
    </div>
  );
}
