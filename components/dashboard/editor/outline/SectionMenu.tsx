"use client";

import { useEffect, useRef } from "react";
import { canDuplicate, canDelete } from "@/lib/editor/layout-commands";
import { t, type StringId } from "@/lib/editor/strings";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editorStore";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { copySelected, duplicateBlock, hideBlock, moveBlock, requestDelete } from "./section-actions";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6 / 17.16 section 3: the section "More" list, opened by the Outline "..." button, the canvas toolbar and a right-click on a section.
// A small role="menu" (arrow keys, Home/End, Esc, outside click) positioned at the pointer / button.
interface Item { id: string; label: StringId; run: () => void; disabled?: boolean; danger?: boolean }

export function SectionMenu() {
  const menu = useSectionUi((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const doc = useEditorStore((s) => s.doc);
  const pageKey = useEditorStore((s) => s.pageKey);
  const readOnly = useEditorStore((s) => s.readOnly);

  useEffect(() => {
    if (!menu) return;
    const close = () => useSectionUi.getState().set({ menu: null });
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", close);
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    return () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("blur", close); };
  }, [menu]);

  if (!menu) return null;
  const key = menu.key;
  const i = doc.order.indexOf(key);
  if (i < 0) return null;
  const n = doc.order.length;
  const hidden = doc.hidden.includes(key);
  const close = () => useSectionUi.getState().set({ menu: null });
  const items: Item[] = [
    { id: "rename", label: "menu.rename", run: () => useSectionUi.getState().set({ renameKey: key }), disabled: readOnly },
    { id: "dup", label: "menu.duplicate", run: () => duplicateBlock(key), disabled: readOnly || !canDuplicate(doc, pageKey, key).ok },
    { id: "copy", label: "menu.copy", run: () => copySelected(key) },
    { id: "addBelow", label: "menu.addBelow", run: () => { useSectionUi.getState().set({ insertAt: i + 1 }); useEditorStore.getState().setPanels({ leftOpen: true, leftTab: "add" }); }, disabled: readOnly },
    { id: "top", label: "menu.moveTop", run: () => moveBlock(key, 0), disabled: readOnly || i === 0 },
    { id: "up", label: "shell.outline.moveUp", run: () => moveBlock(key, i - 1), disabled: readOnly || i === 0 },
    { id: "down", label: "shell.outline.moveDown", run: () => moveBlock(key, i + 1), disabled: readOnly || i === n - 1 },
    { id: "bottom", label: "menu.moveBottom", run: () => moveBlock(key, n - 1), disabled: readOnly || i === n - 1 },
    { id: "hide", label: hidden ? "shell.outline.show" : "shell.outline.hide", run: () => hideBlock(key, !hidden), disabled: readOnly },
    { id: "delete", label: "menu.delete", run: () => requestDelete(key), disabled: readOnly, danger: canDelete(doc, key).ok },
  ];
  const x = Math.max(8, Math.min(menu.x, (typeof window === "undefined" ? 1200 : window.innerWidth) - 216));
  const y = Math.max(8, Math.min(menu.y, (typeof window === "undefined" ? 800 : window.innerHeight) - items.length * 36 - 16));
  const onKey = (e: React.KeyboardEvent) => {
    const els = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
    const at = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    const go = (j: number) => { e.preventDefault(); els[(j + els.length) % els.length]?.focus(); };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(els.length - 1);
    else if (e.key === "Tab") close();
  };
  return (
    <div ref={ref} role="menu" aria-label={t("menu.title")} data-testid="section-menu" onKeyDown={onKey} className="fixed w-52 rounded-md border bg-popover p-1 text-popover-foreground shadow-md" style={{ left: x, top: y, zIndex: "var(--ed-z-popover)" }}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          data-menu-item={it.id}
          onClick={() => { close(); it.run(); }}
          className={cn(FOCUS_RING, "flex min-h-9 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-50", it.danger && "text-destructive")}
        >
          {t(it.label)}
        </button>
      ))}
    </div>
  );
}
