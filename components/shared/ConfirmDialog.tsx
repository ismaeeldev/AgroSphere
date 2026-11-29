"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ConfirmDialogProps {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmationText: string;
  confirmLabel?: string;
  // May return an error message (string) or throw: the dialog then stays open and shows it inline.
  onConfirm: () => void | string | null | Promise<void | string | null>;
  variant?: "destructive" | "default";
  // Rendered between the description and the confirmation input (e.g. a consequences list).
  children?: React.ReactNode;
  /** Verb + object copy, e.g. "Delete category". Overrides confirmLabel when set. */
  actionLabel?: string;
  /** Label while pending, e.g. "Deleting…". */
  pendingLabel?: string;
}

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmationText,
  confirmLabel = "Delete",
  onConfirm,
  variant = "destructive",
  children,
  actionLabel,
  pendingLabel,
}: ConfirmDialogProps) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMatch = value === confirmationText;
  const showMismatch = value.length > 0 && !isMatch;

  const handleConfirm = async () => {
    if (!isMatch || pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await onConfirm();
      if (typeof result === "string" && result.length > 0) {
        setError(result);
        return;
      }
      setOpen(false);
      setValue("");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          setValue("");
          setError(null);
        }
      }}
    >
      <AlertDialogTrigger render={trigger as React.ReactElement} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <div className="space-y-2">
          <Label htmlFor={inputId}>
            Type <span className="font-mono">{confirmationText}</span> to confirm
          </Label>
          <Input
            id={inputId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              // Enter confirms once the phrase matches (there is no <form> to submit).
              if (e.key === "Enter" && isMatch && !pending) {
                e.preventDefault();
                void handleConfirm();
              }
            }}
            autoComplete="off"
            aria-invalid={showMismatch}
            disabled={pending}
          />
          {showMismatch && (
            <p className="text-xs text-destructive" role="status">
              Doesn&apos;t match yet. Enter exactly <span className="font-mono">{confirmationText}</span> (case-sensitive).
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus={variant === "destructive"} disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={variant === "destructive" ? "destructive" : "default"}
            disabled={!isMatch || pending}
            onClick={handleConfirm}
            className={
              variant === "destructive"
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:bg-destructive/30 disabled:text-destructive-foreground/70 disabled:opacity-100"
                : undefined
            }
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {pending && pendingLabel ? pendingLabel : (actionLabel ?? confirmLabel)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
