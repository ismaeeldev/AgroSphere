"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/editor/strings";
import { ConfirmDialog } from "./ui";

// Module 17.2: the dialogs of 17.16 section 5/9. Publish and Session expired are used by the shell today; the rest are built now so every later
// sub-module reuses the same wording (and the state gallery can screenshot them). The six confirmation dialogs are exactly:
// delete, discard, restore, leave-with-unsaved, publish, hide-on-every-device (the last one arrives with 17.8).
type Base = { open: boolean; onOpenChange: (o: boolean) => void };

export function PublishDialog({ open, onOpenChange, onConfirm, busy, failed }: Base & { onConfirm: () => void; busy?: boolean; failed?: boolean }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("publish.title")}
      description={failed ? t("publish.failed") : t("publish.body")}
      cancelLabel={t("publish.cancel")}
      confirmLabel={failed ? t("publish.tryAgain") : t("publish.confirm")}
      onConfirm={onConfirm}
      busy={busy}
    />
  );
}

export function DiscardDialog({ open, onOpenChange, onConfirm }: Base & { onConfirm: () => void }) {
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} title={t("discard.title")} description={t("discard.body")} cancelLabel={t("discard.keep")} confirmLabel={t("discard.confirm")} onConfirm={onConfirm} destructive />
  );
}

export function DeleteDialog({ open, onOpenChange, onConfirm }: Base & { onConfirm: () => void }) {
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} title={t("delete.title")} description={t("delete.body")} cancelLabel={t("publish.cancel")} confirmLabel={t("delete.confirm")} onConfirm={onConfirm} destructive />
  );
}

export function RestoreDialog({ open, onOpenChange, onConfirm, date }: Base & { onConfirm: () => void; date: string }) {
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} title={t("restore.title")} description={t("restore.body", { date })} cancelLabel={t("publish.cancel")} confirmLabel={t("restore.confirm")} onConfirm={onConfirm} destructive />
  );
}

export function LeaveDialog({ open, onOpenChange, onConfirm }: Base & { onConfirm: () => void }) {
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange} title={t("leave.title")} description={t("leave.body")} cancelLabel={t("leave.stay")} confirmLabel={t("leave.confirm")} onConfirm={onConfirm} />
  );
}

/** Conflict dialog (copy #6). The comparison itself arrives with 17.9; here it is the chooser. */
export function ConflictDialog({ open, onOpenChange, name, time, onKeepMine, onUseTheirs, onCompare }: Base & { name: string; time: string; onKeepMine: () => void; onUseTheirs: () => void; onCompare: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("conflict.title")}</DialogTitle>
          <DialogDescription>{t("conflict.body", { name, time })}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:flex-wrap">
          <Button variant="outline" onClick={onCompare}>{t("conflict.compare")}</Button>
          <Button variant="outline" onClick={onUseTheirs}>{t("conflict.useTheirs")}</Button>
          <Button onClick={onKeepMine}>{t("conflict.keepMine")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Session expired (copy #16): cannot be dismissed by Esc or a click outside; the draft stays in the page behind it. */
export function SessionExpiredDialog({ open, onSignIn }: { open: boolean; onSignIn: () => void }) {
  return (
    <Dialog open={open} onOpenChange={() => {}} disablePointerDismissal>
      <DialogContent role="alertdialog" data-testid="session-expired">
        <DialogHeader>
          <DialogTitle>{t("session.title")}</DialogTitle>
          <DialogDescription>{t("session.body")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onSignIn}>{t("session.action")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Non-blocking offer (17.9): unsaved work from this device is newer than the saved page. Restore re-submits it; Discard drops it. */
export function RestoreDraftPrompt({ time, onRestore, onDiscard }: { time: string; onRestore: () => void; onDiscard: () => void }) {
  return (
    <div role="status" data-testid="restore-draft" className="absolute bottom-4 left-1/2 z-50 flex max-w-md -translate-x-1/2 flex-col gap-2 rounded-lg border bg-card p-3 shadow-md">
      <p className="text-sm font-medium">{t("restore.draft.title", { time })}</p>
      <p className="text-xs text-muted-foreground">{t("restore.draft.body")}</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onDiscard} data-testid="restore-draft-discard">{t("restore.draft.discard")}</Button>
        <Button size="sm" onClick={onRestore} data-testid="restore-draft-restore">{t("restore.draft.restore")}</Button>
      </div>
    </div>
  );
}
