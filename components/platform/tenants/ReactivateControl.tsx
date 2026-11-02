"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

// For a billing-suspended tenant, this path is fully automatic (a future Stripe webhook calling
// reactivateTenant(id, "payment_recovery")) — showing a clickable button here would imply a
// manual action that the API route itself explicitly rejects, so this renders a passive status
// badge instead, per the UI Reference.
export function ReactivateControl({
  tenantId,
  tenantName,
  suspensionReason,
}: {
  tenantId: string;
  tenantName: string;
  suspensionReason: string;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (suspensionReason === "billing") {
    return <Badge className="bg-warning/20 text-warning">Awaiting payment recovery</Badge>;
  }

  async function handleReactivate() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/reactivate`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Could not reactivate this tenant.");
        return;
      }
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button size="sm" disabled={submitting} className="w-full justify-start rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
            {submitting ? <Loader2 className="size-4 animate-spin" /> : "Reactivate Merchant Store"}
          </Button>
        }
      />
      <AlertDialogContent className="rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-heading font-bold text-slate-900">Reactivate Merchant Store</AlertDialogTitle>
          <AlertDialogDescription>
            Reactivating will immediately restore full Storefront ordering and Dashboard management access for <strong className="text-slate-800">{tenantName}</strong>.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={handleReactivate} className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold">
            Confirm Reactivation
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
