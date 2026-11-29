"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

// Module 6.2 — "Skip setup guide" dismiss control, tenant_owner/tenant_admin-only (the caller
// decides whether to render this at all). Per the UI Reference this is a LIGHTWEIGHT, non-typed
// confirmation (unlike the shared ConfirmDialog, which requires typing a confirmation phrase and
// is reserved for destructive actions) — dismissing the setup guide isn't destructive, so a plain
// AlertDialog confirm/cancel is the correct variant here.
export function SkipSetupGuideControl() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/setup/dismiss", { method: "POST" });
      if (!res.ok) {
        // The confirm dialog closes on click, so an inline error alone would be invisible: toast too.
        setError("Could not skip the setup guide. Please try again.");
        toast.error("Could not skip the setup guide. Please try again.", { duration: TOAST_DURATION.error });
        return;
      }
      toast.success("Setup guide skipped. You can reopen it from the sidebar.", { duration: TOAST_DURATION.success });
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="pt-2">
      <AlertDialog>
        <AlertDialogTrigger
          render={
            <button
              type="button"
              className="text-sm text-muted-foreground underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 outline-none rounded-sm"
            >
              Skip setup guide
            </button>
          }
        />
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Skip setup guide?</AlertDialogTitle>
            <AlertDialogDescription>
              You can always come back to this guide later from the sidebar&apos;s &quot;Setup Guide&quot; link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirm} disabled={submitting}>
              Skip guide
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
