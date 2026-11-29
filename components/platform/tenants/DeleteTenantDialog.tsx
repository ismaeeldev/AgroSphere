"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

// The highest-friction action in the entire Super Admin interface. Reuses the shared
// ConfirmDialog (exact, case-sensitive typed confirmation — no trim/lowercase leniency).
export function DeleteTenantDialog({ tenantId, subdomain }: { tenantId: string; subdomain: string }) {
  const router = useRouter();
  const reasonId = useId();
  const ackId = useId();
  // F-603: a reason is required; open paid orders need an explicit acknowledgement (the server tells us when).
  const [reason, setReason] = useState("");
  const [openOrdersMsg, setOpenOrdersMsg] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  // Returns an error message (dialog stays open, shown inline) or null on success.
  async function handleDelete(): Promise<string | null> {
    const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmSubdomain: subdomain, reason: reason.trim(), acknowledgeOpenOrders: acknowledged }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (body?.error === "open_paid_orders") setOpenOrdersMsg(body.message ?? "This store has paid orders that are not delivered yet.");
      return body?.message ?? "Could not delete this tenant.";
    }
    if (Array.isArray(body?.warnings) && body.warnings.includes("export_job_enqueue_failed")) {
      toast.warning("Store scheduled for deletion, but the customer notification emails could not be queued.");
    }
    toast.success("Store scheduled for deletion. It can be restored during the deletion window.");
    router.refresh();
    return null;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" size="sm" className="min-h-11 w-full justify-start rounded-md border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-foreground">
          Permanently Delete Tenant
        </Button>
      }
      title="Delete Merchant Tenant"
      description={`Type the exact subdomain below to schedule ${subdomain} for deletion.`}
      confirmationText={subdomain}
      confirmLabel="Permanently Delete Store"
      variant="destructive"
      onConfirm={handleDelete}
    >
      <div className="mb-3 space-y-1.5">
        <label htmlFor={reasonId} className="text-xs font-semibold text-foreground">
          Reason for deletion (required, audited)
        </label>
        <Textarea
          id={reasonId}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={2}
          required
          className="w-full bg-background text-sm"
        />
      </div>
      {openOrdersMsg && (
        <div role="alert" className="mb-3 rounded-md border border-warning/50 bg-warning/10 p-3 text-xs text-foreground">
          <p>{openOrdersMsg}</p>
          <label htmlFor={ackId} className="mt-2 flex cursor-pointer items-start gap-2 font-semibold">
            <input id={ackId} type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-0.5 cursor-pointer accent-primary" />
            I understand these customers will be stranded. Delete anyway.
          </label>
        </div>
      )}
      <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-xs leading-relaxed text-foreground">
        <p className="mb-2 flex items-center gap-1.5 font-bold text-foreground">
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          Permanent Deletion Consequences
        </p>
        <ul className="list-disc space-y-1 pl-4.5 text-foreground">
          <li>The store is scheduled for deletion and is restorable for 30 days.</li>
          <li>The storefront and dashboard become inaccessible immediately.</li>
          <li>The subdomain is retired and can never be reused.</li>
          <li>Customers are notified by email.</li>
          <li>After 30 days, staff accounts and AI/document data are permanently purged.</li>
        </ul>
      </div>
    </ConfirmDialog>
  );
}
