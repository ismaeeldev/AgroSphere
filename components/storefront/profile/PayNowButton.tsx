"use client";

import { useRef, useState } from "react";
import { Loader2, CreditCard } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";

/** F-1104: resume payment for an order that is still waiting for it (re-opens the same Stripe Checkout Session while it is open). */
export function PayNowButton({ orderId }: { orderId: string }) {
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  async function run() {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const res = await fetch(`/api/storefront/profile/orders/${encodeURIComponent(orderId)}/pay`, { method: "POST", signal: AbortSignal.timeout(30000) });
      const body = await res.json().catch(() => null);
      if (res.ok && typeof body?.url === "string" && /^https:\/\//.test(body.url)) {
        window.location.assign(body.url);
        return;
      }
      toast.error(typeof body?.message === "string" ? body.message : "Could not reopen the payment. Please try again.");
    } catch {
      toast.error("Could not reopen the payment. Check your connection and try again.");
    }
    busy.current = false;
    setLoading(false);
  }
  return (
    <Button type="button" onClick={() => void run()} disabled={loading} className="min-h-11 gap-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <CreditCard className="size-4" aria-hidden="true" />}
      Pay now
    </Button>
  );
}
