"use client";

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

  async function handleRestore() {
    setError(null);
    const res = await fetch(`/api/super-admin/tenants/${tenantId}/restore`, { method: "POST" });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError(body?.message ?? "Could not restore this tenant.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <AlertDialog>
        <AlertDialogTrigger
          render={
            <Button size="sm" className="w-full justify-start rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
              Restore Scheduled Deletion
            </Button>
          }
        />
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading font-bold text-slate-900">Restore Tenant Store</AlertDialogTitle>
            <AlertDialogDescription>
              {wasSuspendedBeforeDeletion
                ? "Restoring will cancel the scheduled permanent deletion. If this tenant was suspended before deletion, it will remain suspended — Restore does not undo a suspension; use Reactivate separately if needed."
                : "Restoring will cancel the scheduled permanent deletion and restore full access."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRestore} className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold">
              Confirm Restoration
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {error && <p className="text-sm text-destructive font-medium">{error}</p>}
    </div>
  );
}
