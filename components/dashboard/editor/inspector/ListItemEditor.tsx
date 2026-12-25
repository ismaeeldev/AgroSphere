"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Link2, Copy, GripVertical, ImagePlus, Plus, Trash2 } from "lucide-react";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import { CharCount } from "@/components/dashboard/forms/CharCount";
import { Input } from "@/components/ui/input";
import type { FieldSpec, ListSpec } from "@/lib/cms/shared";
import { addItemOp, altMoveTarget, canAddItem, dropIndexFromY, duplicateItemOp, itemFieldName, itemTitle, moveItemOp, readItems, removeItemOp, type ListItem } from "@/lib/editor/list-items";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { showUndoToast } from "../ui/UndoToast";
import { LinkPicker } from "../inline/LinkPicker";
import { parseNavLink } from "@/lib/cms/nav-model";

// Module 17.6 / 17.12: the Inspector's list-item editor. Reorder by dragging the handle OR with Alt+Arrow Up/Down on the handle (and the Up / Down
// buttons), add (up to the registry cap), duplicate, remove with an Undo toast. Every change is a command (Undo / autosave / live region work).
const BTN = "inline-flex size-8 items-center justify-center rounded-md border bg-card hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40 max-md:size-11 [@media(pointer:coarse)]:size-11";
const INPUT_CLS = "min-h-8 max-md:min-h-11 w-full rounded-md border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";

export function ItemField({ sectionKey, list, index, spec }: { sectionKey: string; list: string; index: number; spec: FieldSpec }) {
  const id = useId();
  const name = itemFieldName(list, index, spec.key);
  const value = useEditorStore((s) => s.doc.fields[sectionKey]?.[name] ?? "");
  const serverError = useEditorStore((s) => s.saveErrors[`sections.${sectionKey}.${name}`]);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const dispatch = useEditorStore((s) => s.dispatch);
  const openImageDialog = useEditorStore((s) => s.openImageDialog);
  const set = (v: string) => dispatch({ type: "set-field", key: sectionKey, field: name, value: v, coalesceKey: `field:${sectionKey}.${name}` });
  const err = serverError ? <p id={`${id}-err`} role="alert" className="text-xs text-destructive" data-testid="block-field-error">{serverError}</p> : null;
  const descr = [spec.max ? `${id}-count` : "", serverError ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
  if (spec.validate === "navlink") return <NavLinkItemField id={id} spec={spec} value={value} error={serverError} readOnly={readOnly} onSet={set} />;
  if (spec.kind === "image") {
    return (
      <div className="flex flex-col gap-1" data-testid={`item-field-${spec.key}`}>
        <span className="text-sm">{spec.label}</span>
        <div className="flex items-center gap-2">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small preview of a tenant-owned CMS image
            <img src={value} alt="" className="size-12 rounded-md border object-cover" />
          ) : null}
          <button type="button" disabled={readOnly} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border bg-card px-2.5 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11" onClick={() => openImageDialog("replace", sectionKey, name)}>
            <ImagePlus className="size-3.5" aria-hidden="true" />
            {value ? t("list.image.replace") : t("list.image.choose")}
          </button>
          {value ? (
            <button type="button" disabled={readOnly} className="min-h-8 rounded-md px-2 text-xs underline max-md:min-h-11" onClick={() => dispatch({ type: "remove-image", key: sectionKey, field: name })}>{t("list.image.remove")}</button>
          ) : null}
        </div>
        {err}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1" data-testid={`item-field-${spec.key}`}>
      <label htmlFor={id} className="text-sm">{spec.label}</label>
      {spec.kind === "icon" ? (
        <select id={id} value={value} disabled={readOnly} aria-describedby={descr} className={INPUT_CLS} onChange={(e) => set(e.target.value)}>
          <option value="">{t("list.icon.none")}</option>
          {SECTION_ICON_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      ) : spec.kind === "textarea" ? (
        <textarea id={id} value={value} rows={3} maxLength={spec.max} disabled={readOnly} aria-invalid={serverError ? true : undefined} aria-describedby={descr} className={`${INPUT_CLS} py-2`} onChange={(e) => set(e.target.value)} />
      ) : (
        <Input id={id} value={value} maxLength={spec.max} disabled={readOnly} autoComplete="off" aria-invalid={serverError ? true : undefined} aria-describedby={descr} className={INPUT_CLS} onChange={(e) => set(e.target.value)} />
      )}
      {spec.max && spec.kind !== "icon" ? <CharCount id={`${id}-count`} value={value} max={spec.max} /> : null}
      {err}
    </div>
  );
}

/** 17.10 10.4: a header / footer menu link: shows where it goes and opens the same link picker as the inline Link button (pages, custom pages, products, categories, web address). */
function NavLinkItemField({ id, spec, value, error, readOnly, onSet }: { id: string; spec: FieldSpec; value: string; error: string | undefined; readOnly: boolean; onSet: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const bad = !!value && !parseNavLink(value);
  return (
    <div className="flex flex-col gap-1" data-testid={`item-field-${spec.key}`}>
      <span className="text-sm">{spec.label}</span>
      <p className="flex items-center gap-2 break-all rounded-lg border bg-[var(--ed-surface-sunken)] px-2.5 py-1.5 text-sm" data-testid={`item-link-current-${spec.key}`}><Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />{value ? t("link.current", { value }) : t("link.none")}</p>
      {bad || error ? <p id={`${id}-err`} role="alert" className="text-xs text-destructive" data-testid="block-field-error">{error ?? t("link.error")}</p> : null}
      <div className="flex gap-2">
        <button type="button" disabled={readOnly} aria-expanded={open} className="inline-flex min-h-8 items-center rounded-md border bg-card px-2.5 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11" onClick={() => setOpen((o) => !o)}>{t("link.title")}</button>
        {value ? <button type="button" disabled={readOnly} className="min-h-8 rounded-md px-2 text-xs underline max-md:min-h-11" onClick={() => { onSet(""); setOpen(false); }}>{t("link.clear")}</button> : null}
      </div>
      {open ? <LinkPicker value={value} nav disabled={readOnly} autoFocus onApply={(v) => { onSet(v); setOpen(false); }} /> : null}
    </div>
  );
}

export interface ListItemEditorProps {
  sectionKey: string;
  spec: ListSpec;
  /** Replaces the default per-item field inputs (the product picker shows the product name instead). */
  renderBody?: (ctx: { item: ListItem; index: number }) => ReactNode;
  /** Field keys to hide from the default inputs (e.g. the gallery's "decorative" flag is handled by the alt checkbox). */
  hideFields?: readonly string[];
  /** Label for an item row; defaults to the first text value or "<Item> n". */
  titleOf?: (item: ListItem, index: number) => string;
}

export function ListItemEditor({ sectionKey, spec, renderBody, hideFields = [], titleOf }: ListItemEditorProps) {
  const headId = useId();
  const fields = useEditorStore((s) => s.doc.fields[sectionKey]);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const dispatch = useEditorStore((s) => s.dispatch);
  const announce = useEditorStore((s) => s.announce);
  const items = readItems(fields, spec);
  const [open, setOpen] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const handles = useRef<(HTMLButtonElement | null)[]>([]);
  const can = canAddItem(items.length, spec);

  const run = (op: ReturnType<typeof addItemOp>) => dispatch({ type: "layout", op });
  const move = (from: number, to: number) => {
    if (!run(moveItemOp(sectionKey, spec.key, from, to))) return;
    announce(t("list.moved", { name: spec.itemLabel, n: to + 1, total: items.length }));
    setOpen((o) => (o === from ? to : o));
    requestAnimationFrame(() => handles.current[to]?.focus());
  };
  const add = () => {
    if (!run(addItemOp(sectionKey, spec))) return;
    setOpen(items.length);
    announce(t("list.added", { name: spec.itemLabel, n: items.length + 1 }));
  };
  const remove = (i: number) => {
    const label = (titleOf ?? ((it, n) => itemTitle(spec, it, n)))(items[i], i);
    if (!run(removeItemOp(sectionKey, spec.key, i))) return;
    setOpen(null);
    showUndoToast(t("list.removed", { name: label }), () => useEditorStore.getState().undo());
  };
  const duplicate = (i: number) => {
    if (run(duplicateItemOp(sectionKey, spec, i))) announce(t("list.duplicated", { name: spec.itemLabel, n: i + 2 }));
  };
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (!e.altKey) return;
    const to = altMoveTarget(i, e.key, items.length);
    if (to === null) return;
    e.preventDefault();
    move(i, to);
  };
  const overFromPointer = (y: number) => dropIndexFromY(y, rows.current.slice(0, items.length).map((r) => (r ? r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2 : 0)));
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, i: number) => {
    if (readOnly || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    setDrag({ from: i, over: i });
    const onMove = (ev: PointerEvent) => setDrag({ from: i, over: overFromPointer(ev.clientY) });
    const finish = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", finish);
      el.removeEventListener("pointercancel", cancel);
      setDrag(null);
      const to = overFromPointer(ev.clientY);
      if (to !== i) move(i, to);
    };
    const cancel = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", finish);
      el.removeEventListener("pointercancel", cancel);
      setDrag(null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", finish);
    el.addEventListener("pointercancel", cancel);
  };

  return (
    <div className="flex flex-col gap-2" data-testid={`list-${spec.key}`} role="group" aria-labelledby={headId}>
      <div className="flex items-baseline justify-between gap-2">
        <h4 id={headId} className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{spec.label}</h4>
        <span className="rounded-full bg-muted px-2 text-xs tabular-nums text-muted-foreground" data-testid="list-count">{t("list.count", { n: items.length, max: spec.max })}</span>
      </div>
      {items.length === 0 ? <p className="text-xs text-muted-foreground" data-testid="list-empty">{t("list.empty", { name: spec.itemLabel.toLowerCase() })}</p> : null}
      <ol className="flex flex-col gap-2" aria-label={spec.label}>
        {items.map((item, i) => {
          const title = (titleOf ?? ((it, n) => itemTitle(spec, it, n)))(item, i);
          const isOpen = open === i;
          const bodyId = `${headId}-item-${i}`;
          return (
            <li key={i} ref={(el) => { rows.current[i] = el; }} data-testid="list-item" data-index={i} className={`rounded-xl border bg-[var(--ed-surface-raised)] shadow-[var(--ed-shadow-1)] ${isOpen ? "border-[var(--ed-accent-line)]" : ""} ${drag && drag.over === i && drag.from !== i ? "border-primary ring-1 ring-primary" : ""} ${drag?.from === i ? "opacity-60" : ""}`}>
              <div className="flex items-center gap-1 p-1">
                <button ref={(el) => { handles.current[i] = el; }} type="button" disabled={readOnly} className={`${BTN} cursor-grab touch-none active:cursor-grabbing`} aria-label={t("list.handle", { name: title })} aria-describedby={`${headId}-help`} onKeyDown={(e) => onHandleKey(e, i)} onPointerDown={(e) => startDrag(e, i)} data-testid="list-handle">
                  <GripVertical className="size-4" aria-hidden="true" />
                </button>
                <button type="button" className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-start text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary max-md:min-h-11" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setOpen(isOpen ? null : i)}>
                  <ChevronRight className={`size-3.5 shrink-0 text-muted-foreground rtl:rotate-180 ${isOpen ? "rotate-90 rtl:rotate-90" : ""}`} aria-hidden="true" />
                  <span aria-hidden="true" className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-muted px-1 text-[10px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="truncate">{title}</span>
                </button>
                <button type="button" className={BTN} disabled={readOnly || i === 0} aria-label={t("list.up", { name: title })} onClick={() => move(i, i - 1)}><ChevronUp className="size-4" aria-hidden="true" /></button>
                <button type="button" className={BTN} disabled={readOnly || i === items.length - 1} aria-label={t("list.down", { name: title })} onClick={() => move(i, i + 1)}><ChevronDown className="size-4" aria-hidden="true" /></button>
                <button type="button" className={BTN} disabled={readOnly || !can} aria-label={t("list.duplicate", { name: title })} onClick={() => duplicate(i)}><Copy className="size-4" aria-hidden="true" /></button>
                <button type="button" className={BTN} disabled={readOnly} aria-label={t("list.remove", { name: title })} onClick={() => remove(i)} data-testid="list-remove"><Trash2 className="size-4" aria-hidden="true" /></button>
              </div>
              {isOpen ? (
                <div id={bodyId} className="flex flex-col gap-3 rounded-b-xl border-t bg-card p-3">
                  {renderBody ? renderBody({ item, index: i }) : spec.fields.filter((f) => !hideFields.includes(f.key)).map((f) => <ItemField key={f.key} sectionKey={sectionKey} list={spec.key} index={i} spec={f} />)}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <p id={`${headId}-help`} className="text-xs text-muted-foreground">{t("list.help")}</p>
      <button type="button" disabled={readOnly || !can} className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border bg-card px-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11" onClick={add} data-testid="list-add">
        <Plus className="size-4" aria-hidden="true" />
        {can ? t("list.add", { name: spec.itemLabel.toLowerCase() }) : t("list.full", { max: spec.max })}
      </button>
    </div>
  );
}
