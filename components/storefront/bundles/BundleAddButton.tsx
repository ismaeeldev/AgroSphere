"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, ShoppingCart } from "lucide-react";
import { actionError, actionLoading, actionSuccess } from "@/lib/storefront/action-toast";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Add a bundle to the cart. The toast appears the instant the button is pressed and turns into the result; the button itself shows the same progress.
export function BundleAddButton({ bundleId, name, available, size = "md", className = "" }: { bundleId: string; name: string; available: boolean; size?: "md" | "lg"; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const inFlight = useRef(false);
  const h = size === "lg" ? "h-14 px-8 text-base" : "h-11 px-5 text-sm";

  async function add() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const tid = actionLoading(`Adding ${name} to your cart...`);
    try {
      const res = await fetch("/api/storefront/bundles/cart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bundleId, quantity: 1 }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        actionSuccess(`${name} added to your cart`, "cart", tid);
        setDone(true);
        window.setTimeout(() => setDone(false), 2000);
        router.refresh(); // sync the server-rendered cart badge/totals
      } else actionError(d.message ?? "Could not add this bundle.", tid);
    } catch {
      actionError("Network error. The bundle was not added, please try again.", tid);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!available) {
    return <span className={`inline-flex items-center justify-center rounded-full bg-muted font-semibold text-muted-foreground ${h} ${className}`}>Out of stock</span>;
  }
  return (
    <button
      type="button"
      onClick={add}
      disabled={busy}
      aria-busy={busy}
      className={`relative z-10 inline-flex items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground shadow-md shadow-primary/25 transition-[transform,box-shadow,opacity] duration-300 hover:shadow-lg hover:shadow-primary/30 active:scale-[0.97] disabled:opacity-80 motion-reduce:transition-none ${h} ${FOCUS} ${className}`}
    >
      {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : done ? <Check className="size-4" aria-hidden="true" /> : <ShoppingCart className="size-4" aria-hidden="true" />}
      {busy ? "Adding..." : done ? "Added" : "Add to cart"}
    </button>
  );
}
