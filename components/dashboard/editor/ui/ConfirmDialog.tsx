"use client";

import type { ReactNode } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogMedia, AlertDialogTitle } from "@/components/ui/alert-dialog";

// Module 17.2 primitive: the confirmation dialog. 17.16 allows exactly six of them (delete, discard, restore, leave, publish, hide-on-every-device);
// everything else uses an undo toast. Destructive buttons appear ONLY inside these dialogs. Focus returns to the opener on close (base-ui default).
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
  destructive = false,
  busy = false,
  children,
  icon,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  busy?: boolean;
  children?: ReactNode;
  /** UI polish 2: the header illustration; defaults to a warning triangle (destructive) or an info circle. */
  icon?: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia aria-hidden="true" className={destructive ? "size-11 rounded-full bg-destructive/10 text-destructive" : "size-11 rounded-full bg-[var(--ed-accent-soft)] text-primary-ink"}>
            {icon ?? (destructive ? <TriangleAlert className="size-5" /> : <CircleAlert className="size-5" />)}
          </AlertDialogMedia>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} disabled={busy} aria-busy={busy || undefined} onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
