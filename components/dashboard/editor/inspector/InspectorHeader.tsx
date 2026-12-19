"use client";

import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { PAGE_LABELS, type PageKey } from "@/lib/cms/shared";
import { fieldLabel, sectionLabel } from "@/lib/editor/selection-labels";
import { t } from "@/lib/editor/strings";
import { typeOfKey } from "@/lib/editor/layout-commands";
import { useEditorStore } from "@/stores/editorStore";
import { BlockIcon } from "../ui";

/** UI polish 2: the sticky inspector header: block-type icon, the section name and a "Page > Section > Field" path. Test ids are unchanged. */
export function InspectorHeader({ selection, field, pageKey }: { selection: string | null; field: string | null; pageKey: PageKey }) {
  const doc = useEditorStore((s) => s.doc);
  const page = (PAGE_LABELS as Record<string, string | undefined>)[pageKey] ?? t("shell.page");
  if (!selection) {
    return (
      <header className="sticky top-0 z-10 flex items-center gap-2.5 border-b bg-card px-4 py-3">
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-[var(--ed-accent-soft)] text-primary-ink"><SlidersHorizontal className="size-4" /></span>
        <h2 className="font-heading text-base">{t("shell.inspector.title")}</h2>
      </header>
    );
  }
  const section = sectionLabel(pageKey, selection);
  return (
    <header className="sticky top-0 z-10 flex flex-col gap-1.5 border-b bg-card px-4 py-3">
      <div className="flex items-center gap-2.5">
        <BlockIcon type={typeOfKey(doc, selection)} className="size-8 rounded-lg" iconClassName="size-4" />
        <h2 className="min-w-0 flex-1 truncate font-heading text-base" data-testid="inspector-section" title={section}>{section}</h2>
      </div>
      <nav aria-label={t("insp.crumbs")} className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
        <span className="truncate">{page}</span>
        <ChevronRight className="size-3 shrink-0 rtl:rotate-180" aria-hidden="true" />
        <span className={field ? "truncate" : "truncate text-foreground"} aria-current={field ? undefined : "location"}>{section}</span>
        {field ? (
          <>
            <ChevronRight className="size-3 shrink-0 rtl:rotate-180" aria-hidden="true" />
            <span className="truncate text-foreground" aria-current="location" data-testid="inspector-field">{fieldLabel(pageKey, selection, field)}</span>
          </>
        ) : null}
      </nav>
    </header>
  );
}
