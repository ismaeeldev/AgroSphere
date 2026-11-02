"use client";

import { useState } from "react";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TOAST_DURATION } from "@/lib/toasts";
import { WISHLIST_REMOVED, WISHLIST_SAVED } from "@/lib/storefront/catalog-copy";

// Module 7.3 — wishlist / save-for-later STUB (SRS 3.14.5).
//
// DELIBERATELY NOT PLAN-GATED: SRS 3.14.5 is explicitly "every plan, storefront". This component
// takes no plan prop and calls no requirePlan()/plan check of any kind — every tenant's farmers get
// the same toggle. (Contrast BackInStockButton, which IS gated to Standard+ and re-verified
// server-side, because it writes real data.)
//
// Stub scope: an optimistic, client-only toggle. Nothing is persisted yet, so there is nothing
// server-side to protect here — the toggle resets on reload, by design, until SRS 3.14.5's module.
export function WishlistButton({ productId, productName, className }: { productId: string; productName: string; className?: string }) {
  const [saved, setSaved] = useState(false);

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = !saved;
    setSaved(next); // optimistic
    // SRS 3.14.5 (wishlist module): the real per-customer persistence call plugs in HERE —
    // e.g. `await toggleWishlistAction(productId)`, reverting `saved` on failure. productId is
    // already threaded through for it.
    void productId;
    toast.info(next ? WISHLIST_SAVED : WISHLIST_REMOVED, { duration: TOAST_DURATION.info });
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      className={cn(
        "relative z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border bg-white/90 backdrop-blur shadow-sm transition-colors",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        saved ? "border-destructive/30 text-destructive" : "border-border text-muted-foreground hover:text-destructive hover:border-destructive/30",
        className
      )}
    >
      <Heart className="h-5 w-5" fill={saved ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}
