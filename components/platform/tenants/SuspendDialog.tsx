"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
// trigger applies later (billing reactivates automatically via the Stripe webhook, or by the platform owner's
// audited override; policy violation is the manual platform_owner-only path). ThemeGuideline 8.6: the action is
// destructive, so the operator must also TYPE the word SUSPEND before the button enables.
export function SuspendDialog({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [detail, setDetail] = useState("");
  const [typed, setTyped] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = reason.length > 0 && (reason !== "other" || detail.trim().length > 0) && typed.trim().toUpperCase() === "SUSPEND";

  async function handleSuspend() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/suspend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, detail: reason === "other" ? detail : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const m = body.message ?? "Could not suspend this tenant.";
        setError(m);
        toast.error(m);
        return;
      }
      setOpen(false);
      setTyped("");
      toast.success("Tenant suspended. Their storefront and dashboard are now blocked.");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="min-h-11 w-full justify-start rounded-md border-input text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-foreground">
            Suspend Merchant Access
          </Button>
        }
      />
      <DialogContent className="rounded-lg">
        <DialogHeader>
          <DialogTitle className="font-heading font-bold text-foreground">Suspend Merchant Access</DialogTitle>
          <DialogDescription>
            Suspending blocks Storefront and Dashboard access for this tenant&apos;s users, except
            for billing recovery and in-flight order fulfillment.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          <Select value={reason} onValueChange={(value) => setReason(value ?? "")}>
            <SelectTrigger className="rounded-md">
              <SelectValue placeholder="Select suspension reason">
                {(v: string | null) => (v ? REASON_LABELS[v] ?? v : "Select suspension reason")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="rounded-md">
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {reason === "billing" && (
            <p className="text-xs text-muted-foreground">Billing: the tenant is reactivated automatically after payment is recovered.</p>
          )}
          {reason === "policy_violation" && (
            <p className="text-xs text-muted-foreground">Policy violation: manual reactivation only, by a platform owner.</p>
          )}
          {reason === "other" && (
            <Textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              aria-label="Suspension reason details"
              placeholder="Describe the operational reason for suspension"
              rows={3}
              autoFocus
              className="rounded-md"
            />
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="suspend-confirm" className="text-xs font-medium text-foreground">Type SUSPEND to confirm</label>
          <Input id="suspend-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="rounded-md" disabled={submitting} />
        </div>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={!canSubmit || submitting}
            onClick={handleSuspend}
            className="rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:bg-destructive/30 disabled:text-destructive-foreground/70 disabled:opacity-100"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : "Confirm Suspension"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
