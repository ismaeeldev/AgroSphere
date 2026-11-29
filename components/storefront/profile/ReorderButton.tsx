"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { reorderToastMessage } from "@/lib/orders/reorder-messages";

// Module 10.5 integration point for SRS 3.14.6, flipped on by Module 12.2 (`enabled` defaults true).
// Calls the customer-scoped reorder route (a thin loop over addToCart), toasts the exact copy and
// goes to /cart. Props unchanged; an explicit `onClick` still overrides.
export function ReorderButton({
  enabled = true,
  orderId,
  onClick,
}: {
  enabled?: boolean;
  orderId: string;
  onClick?: (orderId: string) => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const busy = useRef(false);

  async function run() {
    if (onClick) return onClick(orderId);
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setStatus("");
    try {
      const res = await fetch(`/api/storefront/profile/orders/${encodeURIComponent(orderId)}/reorder`, { method: "POST", signal: AbortSignal.timeout(60000) });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.addedCount !== "number") throw new Error("reorder_failed");
      const msg = reorderToastMessage(body);
      setStatus(msg.text);
      if (msg.kind === "success") toast.success(msg.text);
      else if (msg.kind === "warning") toast.warning(msg.text);
      else toast.error(msg.text);
      if (body.addedCount > 0) {
        router.push("/cart");
        router.refresh();
      }
    } catch {
      const text = "Couldn't reorder - try again.";
      setStatus(text);
      toast.error(text);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-0" onClick={run} disabled={!enabled || loading} aria-busy={loading} aria-label="Reorder" title={enabled ? undefined : "This order can't be reordered"}>
        {loading ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
        {loading ? "Adding…" : "Reorder"}
      </Button>
      <span className="sr-only" aria-live="polite">
        {status}
      </span>
    </>
  );
}
