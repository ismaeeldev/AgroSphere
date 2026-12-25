"use client";

import { ArrowLeft, ChevronDown, ExternalLink, FileText, Maximize2, MoreHorizontal, Redo2, Trash2, Undo2 } from "lucide-react";
import { useEditorFlowStore } from "@/stores/editorFlowStore";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { DeviceSwitcher } from "./DeviceSwitcher";
import { HelpMenu } from "./HelpMenu";
import { SaveStatus } from "./SaveStatus";
import { ReadOnlyBadge } from "./EditorStates";
import { ZoomMenu } from "./ZoomMenu";
import { ToolbarButton } from "./ui";

// Module 17.2 top bar (52 px, translucent with blur like the dashboard top bar): back, page switcher, device switcher, Fit, undo / redo,
// save status, Preview, Help, Publish. The bar is z-30 (above panels) per 17.16 section 1.
export function TopBar({
  pages,
  pageKey,
  onPage,
  onBack,
  previewHref,
  onPublish,
  publishDisabled,
  publishBusy,
  onShortcuts,
  onReport,
}: {
  pages: { key: string; label: string }[];
  pageKey: string;
  onPage: (key: string) => void;
  onBack: () => void;
  previewHref: string;
  onPublish: () => void;
  publishDisabled: boolean;
  publishBusy: boolean;
  onShortcuts: () => void;
  onReport: () => void;
}) {
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const zoom = useEditorStore((s) => s.zoom);
  const setPanels = useEditorStore((s) => s.setPanels);
  const readOnly = useEditorStore((s) => s.readOnly);
  const openDiscard = useEditorFlowStore((s) => s.setDiscardOpen);
  const current = pages.find((p) => p.key === pageKey)?.label ?? pageKey;

  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2 border-b bg-card/90 px-3 shadow-[0_1px_0_0_var(--border)] backdrop-blur" style={{ zIndex: "var(--ed-z-topbar)" }}>
      <Button variant="ghost" size="lg" onClick={onBack} className={`${FOCUS_RING} gap-1.5 px-2`} data-testid="editor-back">
        <ArrowLeft className="size-4" aria-hidden="true" />
        <span className="hidden xl:inline">{t("shell.back")}</span>
        <span className="sr-only xl:hidden">{t("shell.back")}</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="lg" className={`${FOCUS_RING} max-w-52 gap-1.5 rounded-lg bg-[var(--ed-surface-sunken)]`} aria-label={`${t("shell.page")}: ${current}`} title={current} data-testid="editor-page-switcher" />}>
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{current}</span>
          <ChevronDown className="size-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-44">
          {pages.map((p) => (
            <DropdownMenuItem key={p.key} onClick={() => onPage(p.key)} aria-current={p.key === pageKey ? "page" : undefined}>
              {p.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <DeviceSwitcher />
      <ToolbarButton label={t("shell.fit")} action="fit" pressed={zoom === "fit"} onClick={() => setPanels({ zoom: zoom === "fit" ? "100" : "fit" })} icon={<Maximize2 className="size-4" aria-hidden="true" />} data-testid="editor-fit">
        <span className="hidden 2xl:inline" aria-hidden="true">{zoom === "fit" ? t("shell.fit") : t("shell.zoom100")}</span>
      </ToolbarButton>
      <ZoomMenu />
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <div className="flex items-center rounded-lg">
        <ToolbarButton label={t("shell.undo")} action="undo" disabled={!canUndo || readOnly} onClick={() => undo()} icon={<Undo2 className="size-4" aria-hidden="true" />} data-testid="editor-undo" />
        <ToolbarButton label={t("shell.redo")} action="redo" disabled={!canRedo || readOnly} onClick={() => redo()} icon={<Redo2 className="size-4" aria-hidden="true" />} data-testid="editor-redo" />
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
        <span aria-hidden="true" className="h-5 w-px bg-border" />
        {readOnly ? <ReadOnlyBadge /> : null}
        <SaveStatus />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className={`${FOCUS_RING} h-9`} aria-label={t("topbar.more")} disabled={readOnly} data-testid="editor-more" />}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuItem variant="destructive" onClick={() => openDiscard(true)} data-testid="editor-discard">
              <Trash2 aria-hidden="true" />
              {t("discard.menu")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="outline" size="lg" nativeButton={false} render={<a href={previewHref} target="_blank" rel="noopener noreferrer" />} className={`${FOCUS_RING} gap-1.5`}>
          <ExternalLink className="size-4" aria-hidden="true" />
          <span className="hidden xl:inline">{t("shell.preview")}</span>
          <span className="sr-only xl:hidden">{t("shell.preview")}</span>
          <span className="sr-only"> {t("shell.newTab")}</span>
        </Button>
        <HelpMenu onShortcuts={onShortcuts} onReport={onReport} />
        <Button size="lg" className={`${FOCUS_RING} min-w-24 rounded-lg px-4 font-semibold shadow-[var(--ed-shadow-1)]`} disabled={publishDisabled} loading={publishBusy} onClick={onPublish} data-testid="editor-publish">
          {publishBusy ? t("shell.publishing") : t("shell.publish")}
        </Button>
      </div>
    </header>
  );
}
