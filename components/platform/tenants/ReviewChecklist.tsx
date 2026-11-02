"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
  onApproved?: () => void;
  onRejected?: () => void;
}

const CHECKLIST_ITEMS = [
  { key: "trademark", label: "Trademark/legitimacy check completed (public trademark database)" },
  { key: "registry", label: "Business registration number verified against the public registry" },
  { key: "regulatory", label: "Regulatory self-declaration reviewed" },
] as const;

export function ReviewChecklist({ tenantId, businessRegistrationNumber, onApproved, onRejected }: ReviewChecklistProps) {
  const router = useRouter();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allAddressed = CHECKLIST_ITEMS.every((item) => checked[item.key]);

  async function handleApprove() {
    setApproving(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/approve`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Approval failed.");
        return;
      }
      onApproved?.();
      // Re-render the server-side detail page so it reflects the new (non-pending) status.
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setApproving(false);
    }
  }

  async function handleReject() {
    setRejecting(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Rejection failed.");
        return;
      }
      setRejectOpen(false);
      onRejected?.();
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setRejecting(false);
    }
  }

  return (
    <Card className="rounded-2xl border-slate-200/90 shadow-xs">
      <CardHeader className="border-b border-slate-100 pb-4">
        <CardTitle className="text-base font-bold text-slate-900 font-[family-name:var(--font-heading)]">
          Manual Verification Protocol
        </CardTitle>
        <p className="mt-0.5 text-xs text-slate-500">
          All 3 regulatory checks must be manually verified before the merchant application can be approved.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-6">
        {CHECKLIST_ITEMS.map((item) => {
          const isItemChecked = checked[item.key] ?? false;
          return (
            <div
              key={item.key}
              role="presentation"
              onClick={() => setChecked((prev) => ({ ...prev, [item.key]: !isItemChecked }))}
              className={cn(
                "flex items-start gap-3.5 rounded-xl border p-3.5 transition-all cursor-pointer select-none",
                isItemChecked
                  ? "border-emerald-200 bg-emerald-50/60 text-emerald-950"
                  : "border-slate-200/80 bg-slate-50/50 hover:bg-slate-50"
              )}
            >
              <Checkbox
                id={item.key}
                checked={isItemChecked}
                onCheckedChange={(value) => setChecked((prev) => ({ ...prev, [item.key]: value === true }))}
                className="mt-0.5 rounded-md data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
              />
              <Label htmlFor={item.key} className="text-sm font-medium leading-snug cursor-pointer">
                {item.label}
                {item.key === "registry" && businessRegistrationNumber && (
                  <span className="mt-1 block font-mono text-xs text-slate-500">
                    Registration Reference: <strong className="text-slate-800">{businessRegistrationNumber}</strong>
                  </span>
                )}
              </Label>
            </div>
          );
        })}
        {/* Module 8.1 (Pass II step 2): platform staff do not connect Stripe on the tenant's behalf. */}
        <p className="text-xs text-slate-500">
          The tenant owner will complete Stripe onboarding from their own Dashboard after setting their password.
        </p>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
      </CardContent>
      <CardFooter className="flex items-center justify-between border-t border-slate-100 pt-4">
        <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
          <DialogTrigger
            render={
              <Button variant="outline" className="border-rose-200 text-rose-700 hover:bg-rose-50 rounded-xl" disabled={approving}>
                Reject Application
              </Button>
            }
          />
          <DialogContent className="rounded-2xl">
            <DialogHeader>
              <DialogTitle className="font-heading font-bold text-slate-900">Reject Application</DialogTitle>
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
              className="rounded-xl border-slate-200"
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button
                variant="destructive"
                className="rounded-xl"
                disabled={rejecting || rejectReason.trim().length < 10}
                onClick={handleReject}
              >
                {rejecting ? <Loader2 className="size-4 animate-spin" /> : "Confirm Rejection"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Button
          disabled={!allAddressed || approving}
          className={cn(
            "rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold shadow-xs",
            !allAddressed && "cursor-not-allowed opacity-50"
          )}
          onClick={handleApprove}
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
      </CardFooter>
    </Card>
  );
}
