"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";

// SD-102 + A-004: owner self-service plan change and cancellation. A downgrade above the new plan's seat/storage limits comes back as
// 409 downgrade_over_quota with the list of exceeded limits; the owner must tick the acknowledgement before it is re-sent.
type Tier = "startup" | "standard" | "business";
const NAMES: Record<Tier, string> = { startup: "Startup", standard: "Standard", business: "Business" };
const RANK: Record<Tier, number> = { startup: 0, standard: 1, business: 2 };

export function PlanManager({ current, pending, cancelAtPeriodEnd, periodEnd, hasSubscription }: { current: Tier; pending: Tier | null; cancelAtPeriodEnd: boolean; periodEnd: string | null; hasSubscription: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<{ plan: Tier; items: string[] } | null>(null);
  const [ack, setAck] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const when = periodEnd ? new Date(periodEnd).toLocaleDateString(undefined, { dateStyle: "medium" }) : "the end of the billing period";
  if (!hasSubscription) return null;

  async function send(body: Record<string, unknown>, key: string, okMsg: string) {
    setBusy(key);
    try {
      const res = await fetch("/api/dashboard/billing/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string; over?: string[] };
      if (res.ok) {
        toast.success(okMsg);
        setOver(null);
        setAck(false);
        setConfirmCancel(false);
        router.refresh();
      } else if (json.error === "downgrade_over_quota" && body.action === "change") {
        setOver({ plan: body.plan as Tier, items: json.over ?? [] });
      } else {
        toast.error(json.message ?? "Could not apply the change.");
      }
    } catch {
      toast.error("Network error. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="plan-manager-h" className="rounded-xl border border-border/80 bg-background/60 p-4 shadow-2xs backdrop-blur-xs" data-testid="plan-manager">
      <h3 id="plan-manager-h" className="text-sm font-semibold text-foreground">Change or cancel your plan</h3>
      <p className="mt-1 text-xs text-muted-foreground">Upgrades start now and the difference for the rest of this period is prorated. Downgrades and cancellation take effect on {when}.</p>
      {pending && (
        <p role="status" className="mt-2.5 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-sm shadow-2xs backdrop-blur-xs" data-testid="pending-downgrade">
          Downgrade to {NAMES[pending]} scheduled for {when}.{" "}
          <button type="button" className="font-medium text-primary-ink underline underline-offset-4 hover:underline" disabled={busy !== null} onClick={() => send({ action: "change", plan: current }, "keep", "Downgrade cancelled.")}>Keep {NAMES[current]}</button>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(NAMES) as Tier[]).filter((t) => t !== current && t !== pending).map((t) => (
          <Button key={t} type="button" variant={RANK[t] > RANK[current] ? "default" : "outline"} disabled={busy !== null} onClick={() => send({ action: "change", plan: t }, t, RANK[t] > RANK[current] ? `Upgraded to ${NAMES[t]}.` : `Downgrade to ${NAMES[t]} scheduled.`)} className="rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">
            {busy === t ? "Working..." : `${RANK[t] > RANK[current] ? "Upgrade" : "Downgrade"} to ${NAMES[t]}`}
          </Button>
        ))}
      </div>
      {over && (
        <div role="alert" className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-sm shadow-2xs backdrop-blur-xs" data-testid="over-quota-ack">
          <p className="font-semibold text-destructive">Your store is above the {NAMES[over.plan]} plan limits: {over.items.join("; ")}.</p>
          <p className="mt-1 text-xs text-muted-foreground">Your data is kept (read-only where over a limit) and new invites or uploads are blocked until you are within the limits.</p>
          <label className="mt-2.5 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 size-4 rounded border-border" />
            <span>I understand and want to downgrade to {NAMES[over.plan]} anyway.</span>
          </label>
          <Button type="button" className="mt-3 rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" variant="destructive" disabled={!ack || busy !== null} onClick={() => send({ action: "change", plan: over.plan, acknowledgeOverQuota: true }, "ack", `Downgrade to ${NAMES[over.plan]} scheduled.`)}>
            Confirm downgrade
          </Button>
        </div>
      )}
      <div className="mt-4 border-t border-border/70 pt-3">
        {cancelAtPeriodEnd ? (
          <p className="text-sm" data-testid="cancel-scheduled">
            Your subscription ends on {when}; your store goes offline then.{" "}
            <button type="button" className="font-medium text-primary-ink underline underline-offset-4 hover:underline" disabled={busy !== null} onClick={() => send({ action: "resume" }, "resume", "Subscription resumed.")}>Keep my subscription</button>
          </p>
        ) : confirmCancel ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Cancel at {when}? Your store stays online until then.</span>
            <Button type="button" variant="destructive" disabled={busy !== null} onClick={() => send({ action: "cancel" }, "cancel", "Cancellation scheduled.")} className="rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">Yes, cancel at period end</Button>
            <Button type="button" variant="outline" onClick={() => setConfirmCancel(false)} className="rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">Back</Button>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => setConfirmCancel(true)} className="rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">Cancel subscription</Button>
        )}
      </div>
    </section>
  );
}
