"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { stepUpFetch } from "@/components/platform/step-up";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

// Per PROJECT-STATE.md's Module 0.14 decision: trademark lookup and business-registry
// verification are BOTH manual reviewer checks (a free public database search performed
// off-screen), never an automated API — so all 3 review items here are plain checkboxes the
// reviewer manually ticks, not API-status badges. Approve stays disabled until all 3 are ticked;
// there is no "pass vs fail" distinction for a manual check the way there would be for an
// API-backed one — ticking the box IS the record that the reviewer performed the check.
interface ReviewChecklistProps {
  tenantId: string;
  businessRegistrationNumber: string | null;
  /** F-104: true once the applicant clicked the confirm link sent to the owner email. */
  ownerEmailConfirmed?: boolean;
  onApproved?: () => void;
  onRejected?: () => void;
}

const CHECKLIST_ITEMS = [
  { key: "trademark", label: "Look up the company name in the public trademark database and confirm no conflict" },
  { key: "registry", label: "Verify the registration reference below against the official business registry" },
  { key: "regulatory", label: "Review the applicant's regulatory self-declaration" },
] as const;

const STALE_MESSAGE = "This application was already reviewed by someone else. The page has been refreshed.";

export function ReviewChecklist({ tenantId, businessRegistrationNumber, ownerEmailConfirmed = true, onApproved, onRejected }: ReviewChecklistProps) {
  const router = useRouter();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registryEvidence, setRegistryEvidence] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);

  const [emailOffline, setEmailOffline] = useState(false);
  const emailOk = ownerEmailConfirmed || emailOffline;
  const allAddressed = CHECKLIST_ITEMS.every((item) => checked[item.key]) && emailOk;

  function handleRejectOpenChange(open: boolean) {
    if (rejecting) return;
    setRejectError(null);
    setRejectOpen(open);
  }

  async function handleApprove() {
    if (approving || rejecting) return;
    setApproving(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registryEvidence: registryEvidence.trim() || undefined, emailConfirmedOffline: !ownerEmailConfirmed && emailOffline ? true : undefined, checklist: { trademark: checked.trademark === true, registry: checked.registry === true, regulatory: checked.regulatory === true } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && body?.error === "owner_email_unconfirmed") {
          setError(body.message);
          toast.error(body.message);
          return;
        }
        if (res.status === 409) {
          setError(STALE_MESSAGE);
          toast.error(STALE_MESSAGE);
          router.refresh();
          return;
        }
        const m = body.message ?? "Approval failed.";
        setError(m);
        toast.error(m);
        return;
      }
      onApproved?.();
      toast.success("Tenant approved. The owner has been invited.");
      // Re-render the server-side detail page so it reflects the new (non-pending) status.
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setApproving(false);
    }
  }

  async function handleReject() {
    if (approving || rejecting) return;
    setRejecting(true);
    setRejectError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          setRejectOpen(false);
          setError(STALE_MESSAGE);
          toast.error(STALE_MESSAGE);
          router.refresh();
          return;
        }
        const m = body.message ?? "Rejection failed.";
        setRejectError(m);
        toast.error(m);
        return;
      }
      setRejectOpen(false);
      onRejected?.();
      toast.success("Tenant rejected. The applicant has been notified.");
      router.refresh();
    } catch {
      setRejectError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setRejecting(false);
    }
  }

  return (
    <Card className="min-w-0 rounded-xl border shadow-2xs">
      <CardHeader className="border-b border-border pb-4">
        <CardTitle className="text-base font-bold text-foreground font-[family-name:var(--font-heading)]">
          Manual Verification Protocol
        </CardTitle>
        <p className="mt-0.5 text-xs text-muted-foreground">
          All 3 regulatory checks must be manually verified before the merchant application can be approved.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-6">
        {CHECKLIST_ITEMS.map((item) => {
          const isItemChecked = checked[item.key] ?? false;
          return (
            <div
              key={item.key}
              className={cn(
                "flex items-start gap-3.5 rounded-md border p-3.5 transition-colors cursor-pointer select-none",
                isItemChecked
                  ? "border-primary/30 bg-primary/5 text-foreground"
                  : "border-input bg-muted hover:bg-muted"
              )}
            >
              <Checkbox
                id={item.key}
                checked={isItemChecked}
                onCheckedChange={(value) => setChecked((prev) => ({ ...prev, [item.key]: value === true }))}
                className="mt-0.5 rounded-md data-[state=checked]:bg-primary data-[state=checked]:border-primary"
              />
              <Label htmlFor={item.key} className="flex-1 text-sm font-medium leading-snug cursor-pointer">
                {item.label}
                {item.key === "registry" && businessRegistrationNumber && (
                  <span className="mt-1 block font-mono text-xs text-muted-foreground">
                    Registration Reference: <strong className="text-foreground">{businessRegistrationNumber}</strong>
                  </span>
                )}
              </Label>
            </div>
          );
        })}
        {ownerEmailConfirmed ? (
          <p className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">Owner email confirmed by the applicant.</p>
        ) : (
          <div className="flex items-start gap-3.5 rounded-md border border-warning/60 bg-warning/10 p-3.5">
            <Checkbox id="email-offline" checked={emailOffline} onCheckedChange={(v) => setEmailOffline(v === true)} className="mt-0.5" />
            <Label htmlFor="email-offline" className="flex-1 cursor-pointer text-sm font-medium leading-snug">
              The applicant has NOT clicked the email confirmation link. I confirmed the owner email address with them another way (phone or a known contact). This is recorded in the audit log.
            </Label>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="registry-evidence" className="text-xs font-medium">Registry check evidence (optional, kept in the audit log)</Label>
          <Textarea
            id="registry-evidence"
            value={registryEvidence}
            onChange={(e) => setRegistryEvidence(e.target.value.slice(0, 500))}
            maxLength={500}
            rows={2}
            placeholder="e.g. registry URL, extract reference, date checked"
            className="min-h-11 w-full bg-background text-sm"
          />
        </div>
        {/* Module 8.1 (Pass II step 2): platform staff do not connect Stripe on the tenant's behalf. */}
        <p className="text-xs text-muted-foreground">
          The tenant owner will complete Stripe onboarding from their own Dashboard after setting their password.
        </p>
        {!allAddressed && (
          <p id="approve-hint" className="text-xs font-medium text-muted-foreground">
            Tick all 3 checks to enable Approve
          </p>
        )}
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
      </CardContent>
      <CardFooter className="flex min-w-0 flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <Dialog open={rejectOpen} onOpenChange={handleRejectOpenChange}>
          <DialogTrigger
            render={
              <Button variant="outline" className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 rounded-md sm:w-auto" disabled={approving}>
                Reject Application
              </Button>
            }
          />
          <DialogContent className="rounded-lg">
            <DialogHeader>
              <DialogTitle className="font-heading font-bold text-foreground">Reject Application</DialogTitle>
              <DialogDescription>
                Provide a reason — this is sent to the applicant and shown on their application status page.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              aria-label="Rejection reason"
              placeholder="Explain why this application is being rejected (10-1000 characters)"
              minLength={10}
              maxLength={1000}
              rows={4}
              disabled={rejecting}
              className="max-h-40 overflow-y-auto rounded-md border-input"
            />
            <p aria-live="polite" className="text-xs text-muted-foreground">
              {rejectReason.length}/1000
              {rejectReason.trim().length < 10 && " · at least 10 characters"}
            </p>
            {rejectError && <p className="text-sm text-destructive">{rejectError}</p>}
            <DialogFooter>
              <Button
                variant="outline"
                className="rounded-md"
                disabled={rejecting}
                onClick={() => handleRejectOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="rounded-md"
                disabled={rejecting || rejectReason.trim().length < 10}
                onClick={handleReject}
              >
                {rejecting ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Rejecting…
                  </span>
                ) : (
                  "Confirm Rejection"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button
                disabled={!allAddressed || approving}
                aria-describedby={!allAddressed ? "approve-hint" : undefined}
                className={cn(
                  "w-full rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold sm:w-auto",
                  !allAddressed && "cursor-not-allowed opacity-50"
                )}
              >
                {approving ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Approving...
                  </span>
                ) : (
                  "Approve & Provision Store"
                )}
              </Button>
            }
          />
          <AlertDialogContent className="rounded-lg">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-heading font-bold text-foreground">Approve and provision this store?</AlertDialogTitle>
              <AlertDialogDescription>
                This creates the store, the owner account and the starter catalog, and emails the owner an invitation to set their password. It cannot be undone from this screen.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleApprove} className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
                Confirm approval
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardFooter>
    </Card>
  );
}
