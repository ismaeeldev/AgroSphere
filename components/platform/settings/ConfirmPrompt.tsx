"use client";

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

// Module 13.3 (pass 2) - controlled confirm used instead of window.confirm: focus is trapped and restored, Esc cancels, the
// consequence is named in the description, and the confirm button shows a pending state. Super Admin: tokens only.
export function ConfirmPrompt({ open, onOpenChange, title, description, confirmLabel, cancelLabel = "Cancel", destructive = false, busy = false, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11 rounded-xl border-border/80 px-5">{cancelLabel}</AlertDialogCancel>
          <Button variant={destructive ? "destructive" : "default"} className="min-h-11 rounded-xl px-5 transition-colors duration-150 motion-reduce:transition-none" loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
