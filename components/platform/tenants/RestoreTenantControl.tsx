"use client";

import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

// An admin naively clicking Restore could reasonably expect full access returns immediately — but
// if `status` was "suspended" immediately before deletion, it's STILL "suspended" throughout the
// deletion window (delete never touches status, per 5.5's own design) and remains so after
// restore, governed by the ordinary suspension guard independently. The two distinct copy
// variants below set the correct expectation up front rather than let the admin discover this
// only after restoring.
export function RestoreTenantControl({
  tenantId,
  wasSuspendedBeforeDeletion,
}: {
  tenantId: string;
  wasSuspendedBeforeDeletion: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleRestore() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/restore`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const m = body?.message ?? "Could not restore this tenant.";
        setError(m);
        toast.error(m);
        return;
      }
      setOpen(false);
      toast.success("Tenant restored.");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (submitting) return;
          setOpen(next);
          if (!next) setError(null);
        }}
      >
        <AlertDialogTrigger
          render={
            <Button size="sm" className="min-h-11 w-full justify-start rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold">
              Restore Scheduled Deletion
            </Button>
          }
        />
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading font-bold text-foreground">Restore Tenant Store</AlertDialogTitle>
            <AlertDialogDescription>
              {wasSuspendedBeforeDeletion
                ? "Restoring will cancel the scheduled permanent deletion. If this tenant was suspended before deletion, it will remain suspended — Restore does not undo a suspension; use Reactivate separately if needed."
                : "Restoring will cancel the scheduled permanent deletion and restore full access."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-sm text-destructive font-medium">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting} className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRestore} disabled={submitting} className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
              {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Confirm Restoration
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {error && <p className="text-sm text-destructive font-medium">{error}</p>}
    </div>
  );
}
