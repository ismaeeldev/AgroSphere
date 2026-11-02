"use client";

import { useState } from "react";
import type { OrderStatus } from "@prisma/client";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderConfirmDialog } from "./OrderConfirmDialog";
import { cn } from "@/lib/utils";
import { TRANSITION_ACTION_LABELS } from "@/lib/orders/transitions";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// SRS 0.3a's OrderStatusControl — renders ONLY the valid next statuses the server computed from
// the transition table (getValidNextStatuses), never a raw dropdown of every status. The server
// re-validates every click regardless (a stale page can't force an illegal jump).
export function OrderStatusControl({
  validNextStatuses,
  onTransition,
}: {
  validNextStatuses: OrderStatus[];
  onTransition: (toStatus: OrderStatus) => Promise<void>;
}) {
  const [pending, setPending] = useState<OrderStatus | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function run(toStatus: OrderStatus) {
    setPending(toStatus);
    try {
      await onTransition(toStatus);
    } finally {
      setPending(null);
    }
  }

  if (validNextStatuses.length === 0) return null;

  const forward = validNextStatuses.filter((s) => s !== "cancelled");
  const canCancel = validNextStatuses.includes("cancelled");

  return (
    <div className="flex flex-wrap items-center gap-2">
      {forward.map((s) => (
        <Button key={s} onClick={() => void run(s)} disabled={pending !== null} className={cn("min-w-32", FOCUS_RING)}>
          {pending === s ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Updating" /> : TRANSITION_ACTION_LABELS[s] ?? s}
        </Button>
      ))}
      {canCancel && (
        <>
          <Button
            variant="outline"
            onClick={() => setConfirmCancel(true)}
            disabled={pending !== null}
            className={cn("text-destructive hover:text-destructive", FOCUS_RING)}
          >
            {pending === "cancelled" ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Cancelling" /> : "Cancel Order"}
          </Button>
          <OrderConfirmDialog
            open={confirmCancel}
            onOpenChange={setConfirmCancel}
            title="Cancel this order?"
            description="The order will be cancelled and any reserved stock returned to inventory. This can't be undone. Payment refunds are not issued automatically from here."
            confirmLabel="Cancel order"
            cancelLabel="Keep order"
            destructive
            onConfirm={() => {
              setConfirmCancel(false);
              void run("cancelled");
            }}
          />
        </>
      )}
    </div>
  );
}
