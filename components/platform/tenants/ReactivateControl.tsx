"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { stepUpFetch } from "@/components/platform/step-up";
import { toastWithUndo } from "@/components/platform/ui/toast-undo";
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

// Billing-suspended tenants normally reactivate automatically (the Stripe webhook calls
// reactivateTenant(id, "payment_recovery")), so a status badge is always shown for them. The platform
// owner can still force it through an explicit override (payment received off-platform, or a delayed
// webhook): it needs a step-up MFA code and a written reason, and the reason is written to the audit log.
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
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const isBilling = suspensionReason === "billing";
  const reasonOk = reason.trim().length >= 10;

  async function handleReactivate() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/reactivate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isBilling ? { overrideBilling: true, reason: reason.trim() } : {}),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const m = body?.message ?? "Could not reactivate this tenant.";
        setError(m);
        toast.error(m);
        return;
      }
      setOpen(false);
      setReason("");
      if (suspensionReason === "billing" || suspensionReason === "policy_violation") {
        // Undo = suspend again with the SAME reason (an "other" suspension needs free-text detail we do not hold, so it gets no undo).
        toastWithUndo(`${tenantName} reactivated.`, async () => {
          const r = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/suspend`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: suspensionReason }) });
          router.refresh();
          return r.ok ? null : ((await r.json().catch(() => null))?.message ?? "Could not undo the reactivation.");
        });
      } else {
        toast.success(`${tenantName} reactivated.`);
      }
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const label = isBilling ? "Override billing suspension" : "Reactivate Merchant Store";

  return (
    <div className="flex flex-col gap-2">
      {isBilling && <Badge className="w-fit bg-warning/20 text-warning-ink">Awaiting payment recovery (automatic)</Badge>}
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
            <Button
              size="sm"
              variant={isBilling ? "outline" : "default"}
              className={
                isBilling
                  ? "min-h-11 w-full justify-start rounded-md text-xs font-semibold"
                  : "min-h-11 w-full justify-start rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold"
              }
            >
              {label}
            </Button>
          }
        />
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading font-bold text-foreground">{label}</AlertDialogTitle>
            <AlertDialogDescription>
              Reactivating will immediately restore full Storefront ordering and Dashboard management access for <strong className="text-foreground">{tenantName}</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {isBilling && (
            <>
              <p className="text-xs text-muted-foreground">
                This tenant is suspended for non-payment and normally reactivates automatically when payment succeeds. Override only if payment arrived off-platform or the webhook is delayed. An MFA code is required and your reason is recorded in the audit log.
              </p>
              <Textarea
                aria-label="Reason for overriding the billing suspension"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why is this override needed? (min 10 characters)"
                minLength={10}
                maxLength={1000}
                rows={3}
                disabled={submitting}
              />
            </>
          )}
          {error && <p className="text-sm text-destructive font-medium">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting} className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Keep the dialog open until the request settles (and on error) so the reason is not lost.
                e.preventDefault();
                void handleReactivate();
              }}
              disabled={submitting || (isBilling && !reasonOk)}
              className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Confirm Reactivation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
