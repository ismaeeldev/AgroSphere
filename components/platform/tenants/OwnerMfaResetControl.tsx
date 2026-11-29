"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { stepUpFetch } from "@/components/platform/step-up";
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

// Lost-authenticator recovery for a tenant OWNER (docs/MFA-RECOVERY-RUNBOOK.md section 2). Needs a fresh step-up code; audited.
export function OwnerMfaResetControl({ tenantId, tenantName }: { tenantId: string; tenantName: string }) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/owner-mfa-reset`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const m = body?.message ?? "Could not reset the owner's two-step verification.";
        setError(m);
        toast.error(m);
        return;
      }
      setOpen(false);
      toast.success(`Two-step verification reset for the owner of ${tenantName}. They must set it up again at next sign-in.`);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(n) => { if (!submitting) { setOpen(n); if (!n) setError(null); } }}>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" className="min-h-11 w-full justify-start rounded-md text-xs font-semibold">Reset owner two-step verification</Button>} />
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-heading font-bold text-foreground">Reset owner two-step verification</AlertDialogTitle>
          <AlertDialogDescription>
            Use only after verifying the owner of <strong className="text-foreground">{tenantName}</strong> out of band (see the MFA recovery runbook). Their authenticator and recovery codes are removed, all their sessions end, and they must set up two-step verification again. Their password is not changed. This is recorded in the audit log.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting} className="rounded-md">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); void run(); }}
            disabled={submitting}
            className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            Reset two-step verification
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
