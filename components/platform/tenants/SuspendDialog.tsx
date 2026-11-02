"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

const REASON_LABELS: Record<string, string> = {
  billing: "Billing",
  policy_violation: "Policy violation",
  other: "Other",
};

// Capturing the reason accurately at suspend time matters — it determines which reactivation
// trigger applies later (billing is automatic-only via the future Stripe webhook; policy
// violation is the manual platform_owner-only path this same sub-module builds).
export function SuspendDialog({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [detail, setDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = reason.length > 0 && (reason !== "other" || detail.trim().length > 0);

  async function handleSuspend() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/suspend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, detail: reason === "other" ? detail : undefined }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Could not suspend this tenant.");
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="w-full justify-start rounded-xl border-slate-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 hover:text-rose-800">
            Suspend Merchant Access
          </Button>
        }
      />
      <DialogContent className="rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading font-bold text-slate-900">Suspend Merchant Access</DialogTitle>
          <DialogDescription>
            Suspending blocks Storefront and Dashboard access for this tenant&apos;s users, except
            for billing recovery and in-flight order fulfillment.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          <Select value={reason} onValueChange={(value) => setReason(value ?? "")}>
            <SelectTrigger className="rounded-xl">
              <SelectValue placeholder="Select suspension reason" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {reason === "other" && (
            <Textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              aria-label="Suspension reason details"
              placeholder="Describe the operational reason for suspension"
              rows={3}
              autoFocus
              className="rounded-xl"
            />
          )}
        </div>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={!canSubmit || submitting}
            onClick={handleSuspend}
            className="rounded-xl"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : "Confirm Suspension"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
