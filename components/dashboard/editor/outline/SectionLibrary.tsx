"use client";

import { useMemo, useState } from "react";
import { Search, SearchX, Sparkles, Store, MessagesSquare, Mail, Images, LayoutTemplate, Layers, Lock, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { filterLibrary, LIBRARY_CATEGORIES, type LibraryCategory, type LibraryItem } from "@/lib/editor/layout-commands";
import { t, type StringId } from "@/lib/editor/strings";
import { isNewBlock } from "@/lib/editor/new-blocks";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editorStore";
import { BlockIcon, EmptyState, StatusChip } from "../ui";
import { thumbnailShapes } from "./block-thumbnail";
import { dragBus } from "./DragLayer";
import { addBlock, defaultInsertIndex, refusalText } from "./section-actions";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6 Section Library (Add tab): registry-driven categories, search, STATIC thumbnails (inline SVG from a wireframe; no section component is
// ever mounted here), per-card restriction reasons (plan, page, maxPerPage). Click or Enter adds at the chosen position; dragging a card onto the
// canvas drops it at the line. Locked live blocks are not offered.
const CATEGORY_LABEL: Record<LibraryCategory, StringId> = {
  hero: "lib.cat.hero",
  content: "lib.cat.content",
  social: "lib.cat.social",
  catalog: "lib.cat.catalog",
  contact: "lib.cat.contact",
  media: "lib.cat.media",
};

const CATEGORY_ICON: Record<LibraryCategory, LucideIcon> = { hero: LayoutTemplate, content: Layers, social: MessagesSquare, catalog: Store, contact: Mail, media: Images };

export function Thumbnail({ type, category }: { type: string; category: string }) {
  const shapes = thumbnailShapes(type, category);
  return (
    <svg viewBox="0 0 100 60" role="img" aria-hidden="true" data-testid="library-thumb" className="aspect-[5/3] w-full rounded-lg border bg-[color-mix(in_oklab,var(--primary)_5%,var(--ed-surface-sunken))]">
      {shapes.map((s, i) => (
        <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r ?? 0} className={s.tone === "strong" ? "fill-foreground/70" : s.tone === "accent" ? "fill-primary" : "fill-muted-foreground/30"} />
      ))}
    </svg>
  );
}

export function SectionLibrary({ readOnly }: { readOnly: boolean }) {
  const doc = useEditorStore((s) => s.doc);
  const pageKey = useEditorStore((s) => s.pageKey);
  const plan = useEditorStore((s) => s.plan);
  const insertAt = useSectionUi((s) => s.insertAt);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<LibraryCategory | "all">("all");
  const items = useMemo(() => filterLibrary(doc, pageKey, { query, category, plan }), [doc, pageKey, query, category, plan]);
  const all = useMemo(() => filterLibrary(doc, pageKey, { plan }), [doc, pageKey, plan]);
  const present = LIBRARY_CATEGORIES.filter((c) => all.some((i) => i.category === c));
  const at = insertAt !== null ? Math.min(insertAt, doc.order.length) : defaultInsertIndex();

  if (all.length === 0) return <EmptyState text={t("lib.empty")} />;
  return (
    <div className="flex flex-col gap-3" data-testid="section-library">
      <p className="text-xs text-muted-foreground" aria-live="off">{t("lib.position", { n: at + 1 })}{insertAt !== null ? <button type="button" className={cn(FOCUS_RING, "ms-2 underline")} onClick={() => useSectionUi.getState().set({ insertAt: null })}>{t("lib.resetPosition")}</button> : null}</p>
      <div className="relative">
        <Search className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("lib.search")} aria-label={t("lib.search")} className="h-9 rounded-lg bg-[var(--ed-surface-sunken)] ps-8" maxLength={60} />
      </div>
      <div role="group" aria-label={t("lib.categories")} className="flex flex-wrap gap-1">
        {(["all", ...present] as const).map((c) => (
          <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={cn(FOCUS_RING, "min-h-8 rounded-full border px-3 text-xs", category === c ? "border-primary bg-primary text-primary-foreground font-medium" : "bg-card hover:bg-muted")}>
            {c === "all" ? t("lib.cat.all") : t(CATEGORY_LABEL[c])}
          </button>
        ))}
      </div>
      {items.length === 0 ? <EmptyState icon={<SearchX className="size-8" />} text={t("lib.noResults")} action={<button type="button" className={cn(FOCUS_RING, "min-h-8 rounded-md border bg-card px-3 text-xs hover:bg-muted")} onClick={() => { setQuery(""); setCategory("all"); }}>{t("lib.clearSearch")}</button>} /> : (
        <div className="flex flex-col gap-4" aria-label={t("shell.tab.add")} role="group">
          {(category === "all" ? present : [category]).map((c) => {
            const group = items.filter((i) => i.category === c);
            if (!group.length) return null;
            const Icon = CATEGORY_ICON[c];
            return (
              <section key={c} data-testid={`library-group-${c}`} className="flex flex-col gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Icon className="size-3.5" aria-hidden="true" />{t(CATEGORY_LABEL[c])}<span className="ms-auto rounded-full bg-muted px-1.5 text-[10px] tabular-nums normal-case">{group.length}</span></h3>
                <ul className="flex flex-col gap-3">{group.map((it) => <Card key={it.def.type} it={it} readOnly={readOnly} />)}</ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Card({ it, readOnly }: { it: LibraryItem; readOnly: boolean }) {
  const off = readOnly || it.disabled !== null;
  return (
    <li data-library-card={it.def.type} data-disabled={off ? "true" : undefined}>
      <button
        type="button"
        disabled={off}
        aria-label={t("lib.add", { name: it.def.label })}
        onClick={() => addBlock(it.def.type)}
        onPointerDown={(e) => { if (!off && e.button === 0) dragBus.start?.({ kind: "add", type: it.def.type, label: it.def.label }, e); }}
        className={cn(FOCUS_RING, "ed-card-lift flex w-full touch-none flex-col gap-2 rounded-xl border bg-card p-2 text-left enabled:hover:border-primary disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none")}
      >
        <Thumbnail type={it.def.type} category={it.def.category} />
        <span className="flex items-center gap-2"><BlockIcon type={it.def.type} /><span className="min-w-0 flex-1 truncate text-sm font-medium">{it.def.label}</span>{isNewBlock(it.def.type) && !it.disabled ? <StatusChip tone="info" className="min-h-4 px-1.5 text-[10px]"><Sparkles className="size-2.5" aria-hidden="true" />{t("lib.new")}</StatusChip> : null}</span>
        {it.disabled ? <span className="inline-flex items-start gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />{refusalText(it.disabled)}</span> : null}
      </button>
    </li>
  );
}
