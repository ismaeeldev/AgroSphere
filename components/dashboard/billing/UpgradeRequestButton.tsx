"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/dashboard/forms/FormCards";

// Plan CHANGES are confirmed by the AgroSphere team (self-service change is SD-102); the subscription itself is billed via Stripe Checkout. This owner-only action files the billing support
// ticket in one click, pre-filled with the current and requested plan, instead of sending the owner to a blank form.
export function UpgradeRequestButton({
  currentPlanName,
  targetPlanName,
  hasUpgrade,
  readOnly,
}: {
  currentPlanName: string;
  targetPlanName: string | null;
  hasUpgrade: boolean;
  readOnly: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasUpgrade) {
    return (
      <Button variant="outline" nativeButton={false} render={<Link href="/dashboard/support?type=billing&subject=Billing%20question" />}>
        Contact billing support
      </Button>
    );
  }
  if (done) {
    return (
      <p role="status" className="max-w-xs rounded-xl border border-success/30 bg-success/10 p-3.5 text-xs shadow-2xs backdrop-blur-xs">
        Request sent. We will confirm your new price and start date within 1 business day.{" "}
        <Link href="/dashboard/support" className="font-semibold text-primary-ink underline-offset-4 hover:underline">View your ticket</Link>
      </p>
    );
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "billing",
          subject: `Plan upgrade request: ${currentPlanName} to ${targetPlanName ?? "next plan"}`,
          body: `Please upgrade our store from the ${currentPlanName} plan to the ${targetPlanName ?? "next available"} plan. Submitted by the account owner from the Billing page.`,
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        const m = res.status === 429 ? "You have raised too many tickets this hour. Please try again later." : (j?.message ?? "Could not send your request. Please try again.");
        setError(m);
        toast.error(m);
        return;
      }
      setDone(true);
      toast.success("Upgrade request sent. We will confirm within 1 business day.");
    } catch {
      const m = "Could not send your request. Check your connection and try again.";
      setError(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button onClick={() => void submit()} loading={busy} disabled={readOnly} aria-describedby={error ? "upgrade-request-error" : undefined} className="min-h-11 sm:min-h-8">
        Request upgrade to {targetPlanName ?? "next plan"}
      </Button>
      {readOnly ? <p className="text-xs text-muted-foreground">Read-only session: the owner sends this request.</p> : <p className="text-xs text-muted-foreground">We confirm within 1 business day.</p>}
      <FieldError id="upgrade-request-error" message={error} />
    </div>
  );
}
