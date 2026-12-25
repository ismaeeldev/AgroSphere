"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig, Reorder, useDragControls, type DragControls } from "framer-motion";
import { ChevronRight, GripVertical, Lock, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { sectionsMissingAlt } from "@/lib/editor/image-tools";
import { autoScrollSpeed, rowSlot, toIndexForMove } from "@/lib/editor/drag-math";
import { typeOfKey } from "@/lib/editor/layout-commands";
import { specForKey } from "@/lib/editor/doc-map";
import { itemTitle, readItems, itemFieldName } from "@/lib/editor/list-items";
import type { PageKey } from "@/lib/cms/shared";
import { REORDER_GROUP_MAX, ROW_H, outlineEngine, outlineKeyAction, windowRange } from "@/lib/editor/outline-keys";
import { t } from "@/lib/editor/strings";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editorStore";
import { BlockIcon, EmptyState, StatusChip } from "../ui";
import { moveBlock, nameOf, requestDelete } from "./section-actions";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6 Outline (17.16 sections 5 and 8): role="tree" with ONE tab stop, rows that mirror the canvas (hover and selection sync both ways), real
// commands for every change, and two reorder engines: framer-motion Reorder up to 30 rows, a custom pointer engine above that (nested scroll containers
// break Reorder auto-scroll). Above 40 rows only the visible window is rendered; below it rows use content-visibility:auto.

/** 17.10 10.4: the "Header and footer" entry has a fixed pair of regions: pick one to edit it (no reorder, hide, add or delete). */
function GlobalOutline() {
  const order = useEditorStore((s) => s.doc.order);
  const selection = useEditorStore((s) => s.selection);
  const select = useEditorStore((s) => s.select);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  return (
    <div className="flex flex-col gap-2" data-testid="global-outline">
      <p className="text-xs text-muted-foreground">{t("global.outline.hint")}</p>
      <ul className="flex flex-col gap-1">
        {order.map((k) => (
          <li key={k}>
            <Button variant={selection === k ? "secondary" : "ghost"} className={cn(FOCUS_RING, "h-9 w-full justify-start gap-2 max-md:min-h-11")} aria-current={selection === k ? "true" : undefined} data-testid={`global-row-${k}`} onClick={() => select(k)}>
              <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{specForKey(pageKey, { blocks: undefined }, k)?.label ?? k}</span>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OutlinePanel({ readOnly }: { readOnly: boolean }) {
  const pageKey = useEditorStore((s) => s.pageKey);
  return pageKey === "global" ? <GlobalOutline /> : <PageOutline readOnly={readOnly} />;
}

function PageOutline({ readOnly }: { readOnly: boolean }) {
  const doc = useEditorStore((s) => s.doc);
  const selection = useEditorStore((s) => s.selection);
  const select = useEditorStore((s) => s.select);
  const setHover = useEditorStore((s) => s.setHover);
  const hoverKey = useEditorStore((s) => s.hoverKey);
  const order = doc.order;
  const hiddenKeys = doc.hidden;
  const missingAlt = useMemo(() => sectionsMissingAlt(doc), [doc]);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  /** 17.6: list items per section (only sections that have some become expandable). */
  const itemRows = useMemo(() => {
    const out: Record<string, { field: string; title: string }[]> = {};
    for (const k of doc.order) {
      const spec = specForKey(pageKey, doc, k);
      if (!spec) continue;
      const rows: { field: string; title: string }[] = [];
      for (const l of spec.lists) readItems(doc.fields[k], l).forEach((it, i) => rows.push({ field: itemFieldName(l.key, i, l.fields[0]?.key ?? "title"), title: itemTitle(l, it, i) }));
      if (rows.length) out[k] = rows;
    }
    return out;
  }, [doc, pageKey]);
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const dragging = useSectionUi((s) => s.dragging);
  const n = order.length;
  const engine = outlineEngine(n);
  const win = windowRange(n, scrollTop, 440);
  const active = focusKey && order.includes(focusKey) ? focusKey : selection && order.includes(selection) ? selection : order[0];

  // Reorder engine state: a local copy of the order while a row is being dragged (committed once, on release)
  const [local, setLocal] = useState<string[]>(order);
  const dragged = useRef<string | null>(null);
  useEffect(() => { if (!dragged.current) setLocal(order); }, [order]);

  // pointer engine (above 30 rows)
  const lineEl = useRef<HTMLDivElement>(null);
  const startPointerDrag = (key: string, e: React.PointerEvent) => {
    const host = scroller.current;
    if (!host || readOnly) return;
    e.preventDefault();
    const from = order.indexOf(key);
    let slot = from;
    let y = e.clientY;
    let raf = 0;
    let last = 0;
    const pid = e.pointerId;
    const move = (ev: PointerEvent) => { if (ev.pointerId === pid) y = ev.clientY; };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const r = host.getBoundingClientRect();
      const dt = Math.min(64, now - (last || now));
      last = now;
      const sp = autoScrollSpeed(y, r.top, r.bottom, 300);
      if (sp) host.scrollTop += (sp * dt) / 1000;
      slot = rowSlot(y - r.top + host.scrollTop, 0, ROW_H, n);
      if (lineEl.current) { lineEl.current.style.transform = `translateY(${slot * ROW_H - 2}px)`; lineEl.current.style.opacity = "1"; }
    };
    const end = (commit: boolean) => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", esc, true);
      if (lineEl.current) lineEl.current.style.opacity = "0";
      if (commit && slot !== from && slot !== from + 1) moveBlock(key, toIndexForMove(from, slot));
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === pid) end(true); };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pid) end(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", esc, true);
    raf = requestAnimationFrame(frame);
  };

  // Reorder engine (<= 30 rows): the panel scrolls while a row is dragged near its top / bottom edge (auto-scroll, quadratic ease-in like the canvas drag)
  const autoScroll = useRef({ y: 0, raf: 0, last: 0, since: 0 });
  const stopAuto = () => { cancelAnimationFrame(autoScroll.current.raf); autoScroll.current.raf = 0; autoScroll.current.since = 0; };
  const startAuto = () => {
    stopAuto();
    const host = document.getElementById("editor-left-panel");
    if (!host) return;
    const a = autoScroll.current;
    const tick = (now: number) => {
      a.raf = requestAnimationFrame(tick);
      const r = host.getBoundingClientRect();
      const dt = Math.min(64, now - (a.last || now));
      a.last = now;
      const sp = autoScrollSpeed(a.y, r.top, r.bottom, a.since ? now - a.since : 0);
      if (sp) { if (!a.since) a.since = now; host.scrollTop += (sp * dt) / 1000; } else a.since = 0;
    };
    a.last = 0;
    a.raf = requestAnimationFrame(tick);
  };
  useEffect(() => stopAuto, []);

  const focusRow = (k: string | undefined) => {
    if (!k) return;
    setFocusKey(k);
    const idx = order.indexOf(k);
    if (win.virtual && scroller.current && (idx < win.start + 1 || idx > win.end - 2)) scroller.current.scrollTop = Math.max(0, idx * ROW_H - 150);
    requestAnimationFrame(() => refs.current[k]?.focus());
  };

  if (n === 0) return <EmptyState text={t("shell.outline.empty")} />;

  const renderRow = (key: string, i: number, controls?: DragControls) => {
    const isHidden = hiddenKeys.includes(key);
    const isActive = active === key;
    const def = getBlockDefinition(typeOfKey(doc, key));
    const locked = !!def?.locked;
    const kids = !win.virtual ? itemRows[key] : undefined;
    const isOpen = !!kids && expanded.has(key);
    const toggle = (open: boolean) => setExpanded((s) => { const n2 = new Set(s); if (open) n2.add(key); else n2.delete(key); return n2; });
    return (
      <RowShell
        key={key}
        engine={engine}
        value={key}
        controls={controls}
        onDrag={(y) => { autoScroll.current.y = y; }}
        onDragEnd={() => {
          stopAuto();
          const to = local.indexOf(key);
          dragged.current = null;
          if (to >= 0 && to !== order.indexOf(key)) moveBlock(key, to);
          else setLocal(order);
        }}
        onDragStart={() => { dragged.current = key; startAuto(); }}
        liProps={{
          role: "treeitem",
          "aria-selected": selection === key,
          "aria-current": selection === key ? "true" : undefined,
          "aria-level": 1,
          "aria-posinset": i + 1,
          "aria-setsize": n,
          "aria-expanded": kids ? isOpen : undefined,
          "data-outline-row": key,
          "data-hovered": hoverKey === key ? "true" : undefined,
          "data-hidden-row": isHidden ? "true" : undefined,
          tabIndex: isActive ? 0 : -1,
          onPointerEnter: () => setHover(key),
          onPointerLeave: () => setHover(null),
          onFocus: (e) => { if (e.target === e.currentTarget) setFocusKey(key); },
          onClick: (e) => { if ((e.target as HTMLElement).closest("button")) return; select(key); },
          onKeyDown: (e) => {
            if (e.target !== e.currentTarget) return;
            const a = outlineKeyAction(e, i, n);
            if (a.t === "none") return;
            e.preventDefault();
            e.stopPropagation();
            if (a.t === "focus") focusRow(order[a.index]);
            else if (a.t === "move") { if (!readOnly) moveBlock(key, i + a.delta); requestAnimationFrame(() => refs.current[key]?.focus()); }
            else if (a.t === "select") select(key);
            else if (a.t === "rename") { if (!readOnly) useSectionUi.getState().set({ renameKey: key }); }
            else if (a.t === "delete") { if (!readOnly) requestDelete(key); }
            else if (a.t === "expand") { if (kids && !isOpen) toggle(true); else if (kids && isOpen) (e.currentTarget.querySelector('[role="group"] [role="treeitem"]') as HTMLElement | null)?.focus(); }
            else if (a.t === "collapse") { if (kids && isOpen) toggle(false); }
            else if (a.t === "menu") { const r = e.currentTarget.getBoundingClientRect(); useSectionUi.getState().set({ menu: { key, x: r.left + 24, y: r.bottom } }); }
          },
          className: cn(
            "group relative flex cursor-pointer list-none flex-col rounded-lg border border-transparent bg-card px-1.5 text-sm outline-none hover:border-border hover:bg-[var(--ed-surface-raised)] focus-visible:ring-2 focus-visible:ring-ring",
            selection === key && "border-primary/60 bg-[var(--ed-accent-soft)] shadow-[inset_3px_0_0_0_var(--primary)]",
            hoverKey === key && selection !== key && "border-primary/60 border-dashed",
            isHidden && "opacity-60",
            dragging && "pointer-events-none"
          ),
          style: win.virtual ? { height: ROW_H - 4 } : isOpen ? undefined : { contentVisibility: "auto", containIntrinsicSize: "auto 40px" },
        }}
        elRef={(el) => { refs.current[key] = el; }}
      >
        <div className="relative flex h-10 w-full items-center gap-1 [@media(pointer:coarse)]:h-11">
        {kids ? (
          <button type="button" tabIndex={-1} aria-label={`${isOpen ? t("outline.collapse") : t("outline.expand")}: ${nameOf(key)}`} className={cn(FOCUS_RING, "inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground [@media(pointer:coarse)]:size-11")} onClick={() => toggle(!isOpen)}>
            <ChevronRight className={cn("size-3.5", isOpen && "rotate-90")} aria-hidden="true" />
          </button>
        ) : null}
        <span
          data-testid="outline-grip"
          role="img"
          aria-label={t("outline.drag")}
          onPointerDown={(e) => {
            if (readOnly || e.button !== 0) return;
            if (engine === "reorder" && controls) controls.start(e);
            else startPointerDrag(key, e);
          }}
          className="inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground [@media(pointer:coarse)]:size-11"
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </span>
        <BlockIcon type={typeOfKey(doc, key)} className={cn("size-7", selection === key ? "bg-primary text-primary-foreground" : "text-muted-foreground")} />
        <span className="flex min-w-0 flex-1 flex-col items-start justify-center leading-tight">
          <span className="flex max-w-full items-center gap-1.5"><span className="truncate font-medium">{nameOf(key)}</span>{kids ? <span data-testid="outline-count" className="shrink-0 rounded-full bg-muted px-1.5 text-[10px] font-medium tabular-nums text-muted-foreground">{kids.length}</span> : null}</span>
          {isHidden ? <StatusChip className="min-h-4 px-1.5 text-[10px]">{t("shell.outline.hidden")}</StatusChip> : null}
        </span>
        {missingAlt.includes(key) ? <span role="img" aria-label={t("alt.missing")} title={t("img.alt.nudge")} data-testid="missing-alt-dot" className="size-2 shrink-0 rounded-full bg-amber-500" /> : null}
        {locked ? <Lock className="size-3.5 shrink-0 text-muted-foreground" role="img" aria-label={t("outline.locked")} /> : null}
        <div data-testid="outline-actions" className="flex size-7 shrink-0 items-center justify-center opacity-0 transition-opacity duration-100 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:opacity-100">
        <Button variant="ghost" size="icon-xs" tabIndex={isActive ? 0 : -1} aria-haspopup="menu" aria-label={`${t("tb.more")}: ${nameOf(key)}`} className={cn(FOCUS_RING, "[@media(pointer:coarse)]:size-11")} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); useSectionUi.getState().set({ menu: { key, x: Math.max(8, r.right - 208), y: r.bottom + 2 } }); }}>
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </Button>
        </div>
        </div>
        {isOpen && kids ? (
          <ul role="group" aria-label={nameOf(key)} className="relative ms-[2.35rem] flex flex-col gap-0.5 border-s border-[var(--ed-accent-line)] pb-1 ps-2" data-testid="outline-items">
            {kids.map((k2, ci) => (
              <li key={k2.field} role="treeitem" aria-level={2} aria-selected={selection === key && useEditorStore.getState().field === k2.field} aria-posinset={ci + 1} aria-setsize={kids.length} tabIndex={-1} data-outline-item={k2.field}
                className="flex min-h-8 cursor-pointer items-center truncate rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11"
                onClick={(e) => { e.stopPropagation(); select(key, k2.field); }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  const sib = (d: number) => (e.currentTarget.parentElement?.children[ci + d] as HTMLElement | undefined)?.focus();
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(key, k2.field); }
                  else if (e.key === "ArrowDown") { e.preventDefault(); sib(1); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); if (ci === 0) refs.current[key]?.focus(); else sib(-1); }
                  else if (e.key === "ArrowLeft") { e.preventDefault(); refs.current[key]?.focus(); }
                }}>
                <span className="truncate">{k2.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </RowShell>
    );
  };

  const list = engine === "reorder" ? local : order;
  const shown = win.virtual ? list.slice(win.start, win.end) : list;
  const rows = shown.map((k, j) => {
    const i = order.indexOf(k);
    return <RowWithControls key={k} k={k} i={i < 0 ? j : i} render={renderRow} />;
  });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">{t("shell.outline.hint")}</p>
      <MotionConfig reducedMotion="user">
        <div ref={scroller} onScroll={(e) => win.virtual && setScrollTop(e.currentTarget.scrollTop)} className={cn("relative", win.virtual && "max-h-[440px] overflow-y-auto")} data-testid="outline-scroller" data-engine={engine} data-virtual={win.virtual ? "true" : undefined}>
          {engine === "reorder" ? (
            <Reorder.Group as="ul" axis="y" role="tree" aria-label={t("shell.tab.outline")} id="editor-outline" values={local} onReorder={setLocal} className="flex flex-col gap-1">
              {rows}
            </Reorder.Group>
          ) : (
            <ul role="tree" aria-label={t("shell.tab.outline")} id="editor-outline" className="flex flex-col gap-1" style={win.virtual ? { paddingTop: win.start * ROW_H, paddingBottom: (n - win.end) * ROW_H } : undefined}>
              {rows}
            </ul>
          )}
          <div ref={lineEl} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-[3px] w-full rounded-full bg-primary opacity-0" />
        </div>
      </MotionConfig>
      {n > REORDER_GROUP_MAX ? <p className="sr-only">{t("outline.long")}</p> : null}
    </div>
  );
}

/** Each Reorder row owns its drag controls (a hook can't run in a loop). */
function RowWithControls({ k, i, render }: { k: string; i: number; render: (key: string, i: number, c?: DragControls) => React.ReactNode }) {
  const controls = useDragControls();
  return <>{render(k, i, controls)}</>;
}

function RowShell({
  engine,
  value,
  controls,
  liProps,
  elRef,
  onDragStart,
  onDrag,
  onDragEnd,
  children,
}: {
  engine: "reorder" | "pointer";
  value: string;
  controls?: DragControls;
  liProps: React.HTMLAttributes<HTMLLIElement> & Record<string, unknown>;
  elRef: (el: HTMLLIElement | null) => void;
  onDragStart: () => void;
  onDrag?: (clientY: number) => void;
  onDragEnd: () => void;
  children: React.ReactNode;
}) {
  if (engine === "reorder")
    return (
      <Reorder.Item as="li" value={value} dragListener={false} dragControls={controls} onDragStart={onDragStart} onDrag={(_e, info) => onDrag?.(info.point.y)} onDragEnd={onDragEnd} ref={elRef} {...(liProps as object)} whileDrag={{ scale: 1.02 }}>
        {children}
      </Reorder.Item>
    );
  return (
    <li ref={elRef} {...liProps}>
      {children}
    </li>
  );
}
