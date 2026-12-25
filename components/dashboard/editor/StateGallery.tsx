"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { t } from "@/lib/editor/strings";
import { ConflictDialog, DeleteDialog, DiscardDialog, LeaveDialog, PublishDialog, RestoreDialog, SessionExpiredDialog } from "./EditorDialogs";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { ReportProblemDialog } from "./ReportProblemDialog";
import { SaveStatusView } from "./SaveStatus";
import { showUndoToast } from "./ui";
import {
  CanvasDisabled, CanvasFailure, CanvasOffline, CanvasUpdateRequired, CoreDeleteRefused, EmptyStatesList, FieldHints, LockedCard, LockedRegion, OfflineChip, PublishResults, ReadOnlyBanner,
  SaveErrorNotice, ShellSkeleton, SmallScreenNotice, StartHereCard, ToastCopies,
} from "./EditorStates";

// Module 17.2 dev-only state gallery (route guarded by NODE_ENV in the page). Every state of 17.16 section 6 and every dialog of section 9 is on
// this page; `?show=<id>` opens one dialog on load so a screenshot run can visit each deterministically. `small-screen` and `loading` render alone.
const DIALOG_IDS = ["publish", "publish-failed", "discard", "delete", "restore", "leave", "conflict", "session", "shortcuts", "report"] as const;
type DialogId = (typeof DIALOG_IDS)[number];

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} data-gallery-id={id} aria-label={title} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 className="font-heading text-base">{title}</h2>
      {children}
    </section>
  );
}

export function StateGallery({ show }: { show: string | null }) {
  const [open, setOpen] = useState<DialogId | null>((DIALOG_IDS as readonly string[]).includes(show ?? "") ? (show as DialogId) : null);
  const close = (o: boolean) => { if (!o) setOpen(null); };

  if (show === "small-screen") return <SmallScreenNotice forceVisible />;
  if (show === "loading") return <ShellSkeleton />;

  return (
    <TooltipProvider delay={500}>
      <main className="mx-auto flex max-w-5xl flex-col gap-4 bg-background p-6" data-testid="state-gallery">
        <h1 className="font-heading text-xl">Editor state gallery</h1>
        <div className="grid gap-4 md:grid-cols-2">
          <Block id="first-run" title="1. First run"><StartHereCard /></Block>
          <Block id="loading" title="2. Loading"><p className="text-sm text-muted-foreground">Open with ?show=loading</p></Block>
          <Block id="canvas-failure" title="3. Canvas load failure"><CanvasFailure /></Block>
          <Block id="canvas-update" title="3b. Canvas update required"><CanvasUpdateRequired /></Block>
          <Block id="canvas-offline" title="3c. Canvas offline"><CanvasOffline /></Block>
          <Block id="canvas-disabled" title="3d. Live editor turned off"><CanvasDisabled /></Block>
          <Block id="offline" title="4. Offline"><OfflineChip detail /><SaveErrorNotice /></Block>
          <Block id="session" title="5. Session expired"><Button onClick={() => setOpen("session")}>Open</Button></Block>
          <Block id="empty" title="6. Empty states"><EmptyStatesList /></Block>
          <Block id="locked" title="7. Locked region"><LockedRegion /><LockedCard /></Block>
          <Block id="small-screen" title="8. Small screen"><p className="text-sm text-muted-foreground">Open with ?show=small-screen</p></Block>
          <Block id="save-states" title="9. Save states">
            <div className="flex flex-wrap gap-4">
              <SaveStatusView status="saved" offline={false} />
              <SaveStatusView status="saving" offline={false} />
              <SaveStatusView status="error" offline={false} />
              <SaveStatusView status="saved" offline />
            </div>
          </Block>
          <Block id="read-only" title="10. Read-only"><ReadOnlyBanner /></Block>
          <Block id="hints" title="Field hints"><FieldHints /></Block>
          <Block id="messages" title="Refusals, results and toasts">
            <CoreDeleteRefused />
            <PublishResults />
            <ToastCopies />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => showUndoToast(t("delete.toast"), () => {})}>{t("delete.toast")}</Button>
              <Button variant="outline" size="sm" onClick={() => showUndoToast(t("discard.toast"), () => {})}>{t("discard.toast")}</Button>
            </div>
          </Block>
          <Block id="dialogs" title="Dialogs">
            <div className="flex flex-wrap gap-2">
              {DIALOG_IDS.map((id) => (
                <Button key={id} variant="outline" size="sm" data-open-dialog={id} onClick={() => setOpen(id)}>{id}</Button>
              ))}
            </div>
          </Block>
        </div>
      </main>
      <PublishDialog open={open === "publish"} onOpenChange={close} onConfirm={() => setOpen(null)} />
      <PublishDialog open={open === "publish-failed"} onOpenChange={close} onConfirm={() => setOpen(null)} failed />
      <DiscardDialog open={open === "discard"} onOpenChange={close} onConfirm={() => setOpen(null)} />
      <DeleteDialog open={open === "delete"} onOpenChange={close} onConfirm={() => setOpen(null)} />
      <RestoreDialog open={open === "restore"} onOpenChange={close} onConfirm={() => setOpen(null)} date="12 December 2026, 14:32" />
      <LeaveDialog open={open === "leave"} onOpenChange={close} onConfirm={() => setOpen(null)} />
      <ConflictDialog open={open === "conflict"} onOpenChange={close} name="Ali" time="14:32" onKeepMine={() => setOpen(null)} onUseTheirs={() => setOpen(null)} onCompare={() => setOpen(null)} />
      <SessionExpiredDialog open={open === "session"} onSignIn={() => setOpen(null)} />
      <ShortcutsDialog open={open === "shortcuts"} onOpenChange={close} />
      <ReportProblemDialog open={open === "report"} onOpenChange={close} buildId="gallery" pageKey="home" device="desktop" />
    </TooltipProvider>
  );
}
