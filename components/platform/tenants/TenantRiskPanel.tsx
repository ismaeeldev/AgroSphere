"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { stepUpFetch } from "@/components/platform/step-up";

// SA-026 (regulatory review) + SA-042 (Stripe reserve tier). Owner-only controls; both need a note and a fresh MFA step-up.
type Reg = "not_required" | "pending" | "approved";
type Tier = "standard" | "elevated" | "high_risk";

const TIER_LABEL: Record<Tier, string> = { standard: "Standard", elevated: "Elevated", high_risk: "High risk" };

export function TenantRiskPanel({
  tenantId,
  regulatoryReviewStatus,
  reserveTier,
  canEdit,
  disputeRate,
  paidOrders,
  disputed,
  suggestedTier,
}: {
  tenantId: string;
  regulatoryReviewStatus: Reg;
  reserveTier: Tier;
  canEdit: boolean;
  disputeRate: number | null;
  paidOrders: number;
  disputed: number;
  suggestedTier: Tier;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [tier, setTier] = useState<Tier>(reserveTier);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function post(path: string, payload: unknown, okMsg: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.message ?? "Action failed.");
        return;
      }
      toast.success(okMsg);
      setNote("");
      setReason("");
      router.refresh();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const noteOk = note.trim().length >= 3;
  const pending = regulatoryReviewStatus === "pending";
  return (
    <div className="flex flex-col gap-5 text-sm">
      <section aria-labelledby="reg-h" className="flex flex-col gap-2">
        <h2 id="reg-h" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Regulatory review</h2>
        <p>
          {pending && "Pending. Restricted-use products cannot be activated until cleared."}
          {regulatoryReviewStatus === "approved" && "Cleared. Restricted-use products may be activated."}
          {regulatoryReviewStatus === "not_required" && "Not required (no restricted-use declaration)."}
        </p>
        {canEdit && regulatoryReviewStatus !== "not_required" && (
          <>
            <label className="flex flex-col gap-1 text-xs">
              Note (required, audited)
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="min-h-11 bg-background text-sm" />
            </label>
            <Button
              size="sm"
              disabled={!noteOk || busy}
              className="min-h-11 justify-start"
              variant={pending ? "default" : "outline"}
              onClick={() =>
                post("regulatory", { action: pending ? "clear" : "reset", note }, pending ? "Regulatory review cleared." : "Review reset; restricted products deactivated.")
              }
            >
              {pending ? "Clear regulatory review" : "Reset to pending"}
            </Button>
          </>
        )}
      </section>
      <section aria-labelledby="res-h" className="flex flex-col gap-2">
        <h2 id="res-h" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Stripe reserve tier</h2>
        <p>
          Current: <strong>{TIER_LABEL[reserveTier]}</strong>. Dispute rate:{" "}
          {disputeRate === null ? "n/a (no paid orders)" : `${(disputeRate * 100).toFixed(2)}% (${disputed} of ${paidOrders})`}.
          {suggestedTier !== reserveTier && (
            <>
              {" "}Suggested tier: <strong>{TIER_LABEL[suggestedTier]}</strong>.
            </>
          )}
        </p>
        <p className="text-xs text-muted-foreground">A recorded risk flag; the platform does not hold payouts automatically.</p>
        {canEdit && (
          <>
            <NativeSelect aria-label="Reserve tier" value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
              {(Object.keys(TIER_LABEL) as Tier[]).map((t) => (
                <option key={t} value={t}>{TIER_LABEL[t]}</option>
              ))}
            </NativeSelect>
            <label className="flex flex-col gap-1 text-xs">
              Reason (required, audited)
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} className="min-h-11 bg-background text-sm" />
            </label>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || tier === reserveTier || reason.trim().length < 3}
              className="min-h-11 justify-start"
              onClick={() => post("reserve-tier", { tier, reason }, "Reserve tier updated.")}
            >
              Update reserve tier
            </Button>
          </>
        )}
      </section>
    </div>
  );
}
