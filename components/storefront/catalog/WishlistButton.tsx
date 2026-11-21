"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TOAST_DURATION } from "@/lib/toasts";
import { toggleWishlistAction } from "@/app/(storefront)/products/actions";
import { WISHLIST_REMOVED, WISHLIST_SAVED } from "@/lib/storefront/catalog-copy";

// Module 12.5 (SRS 3.14.5): REAL persistence. Every plan tier (no plan prop). Optimistic update, rolled
// back on failure; a guest is sent to /login with a return path. `desired` is sent explicitly so the
// final persisted state equals the last click even if requests resolve out of order.
export function WishlistButton({ productId, productName, className, initialSaved = false }: { productId: string; productName: string; className?: string; initialSaved?: boolean }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialSaved);
  const [pending, setPending] = useState(false);

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (pending) return;
    const prev = saved;
    const next = !prev;
    setSaved(next);
    setPending(true);
    try {
      const r = await toggleWishlistAction({ productId, desired: next });
      if (r.ok) {
        setSaved(r.wishlisted);
        toast.info(r.wishlisted ? WISHLIST_SAVED : WISHLIST_REMOVED, { duration: TOAST_DURATION.info });
      } else {
        setSaved(prev);
        if (r.error === "sign_in_required") {
          toast.info(r.message, { duration: TOAST_DURATION.info });
          router.push(`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        } else {
          toast.error(r.message, { duration: TOAST_DURATION.error });
        }
      }
    } catch {
      setSaved(prev);
      toast.error("Couldn't update your wishlist - try again.", { duration: TOAST_DURATION.error });
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={saved}
      aria-busy={pending}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      className={cn(
        "relative z-20 inline-flex h-11 w-11 disabled:opacity-70 motion-reduce:transition-none items-center justify-center rounded-full border bg-card/90 backdrop-blur shadow-sm transition-colors",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        saved ? "border-destructive/30 text-destructive" : "border-border text-muted-foreground hover:text-destructive hover:border-destructive/30",
        className
      )}
    >
      <Heart className="h-5 w-5" fill={saved ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}
