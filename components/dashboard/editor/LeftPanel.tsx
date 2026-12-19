"use client";

import { FileText, History, ListTree, Palette, Plus, ShieldCheck } from "lucide-react";
import { t, type StringId } from "@/lib/editor/strings";
import { useEditorStore, type LeftTab } from "@/stores/editorStore";
import { ToolbarButton } from "./ui";
import { BrandPanel } from "./panels/BrandPanel";
import { ChecksPanel } from "./panels/ChecksPanel";
import { HistoryPanel } from "./panels/HistoryPanel";
import { NoticesPanel } from "./panels/NoticesPanel";
import { PagesPanel } from "./panels/PagesPanel";
import { OutlinePanel } from "./outline/OutlinePanel";
import { SectionLibrary } from "./outline/SectionLibrary";

// Module 17.2 left rail + panel. Rail tabs (17.16 section 5): Add, Outline, Pages, Brand, Checks. The Outline is the accessible model of the page: a
// role="tree" with roving tabindex (Up/Down, Home/End, Enter selects, Alt+Up/Down reorders). Moves and hiding are real commands (dispatch + undo).
export const LEFT_TABS: { id: LeftTab; label: StringId; icon: typeof Plus }[] = [
  { id: "add", label: "shell.tab.add", icon: Plus },
  { id: "outline", label: "shell.tab.outline", icon: ListTree },
  { id: "pages", label: "shell.tab.pages", icon: FileText },
  { id: "brand", label: "shell.tab.brand", icon: Palette },
  { id: "checks", label: "shell.tab.checks", icon: ShieldCheck },
  { id: "history", label: "shell.tab.history", icon: History },
];

export function LeftRail({ onPick }: { onPick: (tab: LeftTab) => void }) {
  const tab = useEditorStore((s) => s.leftTab);
  const open = useEditorStore((s) => s.leftOpen);
  return (
    <nav aria-label={t("shell.leftPanel")} className="flex w-14 shrink-0 flex-col items-center gap-1 border-r bg-[var(--ed-surface-raised)] py-2" style={{ zIndex: "var(--ed-z-panel)" }}>
      {LEFT_TABS.map(({ id, label, icon: Icon }) => (
        <ToolbarButton
          key={id}
          label={t(label)}
          icon={<Icon className="size-[18px]" aria-hidden="true" />}
          className="ed-rail-btn relative h-12 w-12 flex-col gap-0.5 px-0 [@media(pointer:coarse)]:h-14"
          pressed={open && tab === id}
          onClick={() => onPick(id)}
          data-tab={id}
          aria-expanded={open && tab === id}
          aria-controls="editor-left-panel"
        >
          <span aria-hidden="true" className="max-w-12 truncate text-[10px] font-medium leading-none">{t(label)}</span>
        </ToolbarButton>
      ))}
    </nav>
  );
}

export function LeftPanelBody({ pages, currentPage, onPage, readOnly, userId, canNotices }: { pages: { key: string; label: string; custom?: boolean }[]; currentPage: string; onPage: (key: string) => void; readOnly: boolean; userId: string; canNotices: boolean }) {
  const tab = useEditorStore((s) => s.leftTab);
  const title = LEFT_TABS.find((x) => x.id === tab)!.label;
  const TabIcon = LEFT_TABS.find((x) => x.id === tab)!.icon;
  return (
    <div id="editor-left-panel" role="region" aria-label={t(title)} tabIndex={-1} className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 outline-none">
      <h2 className="flex items-center gap-2 border-b pb-3 font-heading text-base"><span aria-hidden="true" className="grid size-7 place-items-center rounded-lg bg-[var(--ed-accent-soft)] text-primary-ink"><TabIcon className="size-4" /></span>{t(title)}</h2>
      {tab === "outline" ? <OutlinePanel readOnly={readOnly} /> : null}
      {tab === "add" ? <SectionLibrary readOnly={readOnly} /> : null}
      {tab === "brand" ? (
        <div className="flex flex-col gap-6">
          <BrandPanel readOnly={readOnly} />
          {canNotices ? <div className="border-t pt-4"><NoticesPanel allowed readOnly={readOnly} /></div> : null}
        </div>
      ) : null}
      {tab === "checks" ? <ChecksPanel /> : null}
      {tab === "history" ? <HistoryPanel userId={userId} readOnly={readOnly} /> : null}
      {tab === "pages" ? <PagesPanel pages={pages} currentPage={currentPage} onPage={onPage} readOnly={readOnly} /> : null}
    </div>
  );
}
