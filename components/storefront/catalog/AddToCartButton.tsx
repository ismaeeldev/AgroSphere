"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, ShoppingCart } from "lucide-react";
import { toast } from "@/lib/toast";
import { actionError, actionLoading, actionSuccess, actionWarning } from "@/lib/storefront/action-toast";
import { cn } from "@/lib/utils";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { addToCartAction } from "@/app/(storefront)/products/actions";

const maxAvailableMessage = (n: number) => `Max available: ${n}`;

// Module 7.3 — the REAL add-to-cart control. Every click goes through addToCartAction, which
// re-verifies the product (still this tenant's, active, not archived, in stock) on the server at
// click time; the page's rendered state is never trusted. A product that was archived/deactivated
// or sold out after the page loaded (a stale tab) is refused with an error toast, and the page is
// refreshed so the farmer sees its current state.
//
// Module 7.4: the server action now performs the persisted Cart/CartItem write itself (capped at
// stock) — this component no longer inserts into any client-side cart state. On success it
// router.refresh()es so the server-rendered navbar badge shows the real persisted count.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function AddToCartButton({
  productId,
  quantity = 1,
  variant = "card",
  className,
  productName,
  showViewCart = false,
}: {
  productId: string;
  /** Names the product in the accessible label, so a grid of identical "Add" buttons stays distinguishable. */
  productName?: string;
  quantity?: number;
  variant?: "card" | "hero";
  className?: string;
  /** Hero variant only: after a successful add, show a persistent "View cart" link under the button. */
  showViewCart?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [justAdded, setJustAdded] = useState(false);
  const [everAdded, setEverAdded] = useState(false);

  function onClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (pending) return;
    startTransition(async () => {
      // Feedback starts on the tap; this same toast then turns into the result.
      const tid = actionLoading(productName ? `Adding ${productName} to your cart...` : "Adding to your cart...");
      try {
        const result = await addToCartAction(productId, quantity);
        if (!result.ok) {
          actionError(result.message, tid);
          router.refresh();
          return;
        }
        if (result.capped) {
          actionWarning(`${result.item.name}: ${maxAvailableMessage(result.maxAvailable)} — your cart has the maximum.`, tid);
        } else if (result.quantity > 1) {
          actionSuccess(cartToasts.increaseQuantity.success(result.item.name), "cart", tid);
        } else {
          actionSuccess(cartToasts.add.success(result.item.name), "cart", tid);
        }
        router.refresh();
        setJustAdded(true);
        setEverAdded(true);
        setTimeout(() => setJustAdded(false), 2000);
      } catch {
        actionError("Couldn't add to cart. Check your connection and try again.", tid);
      }
    });
  }

  const Icon = pending ? Loader2 : justAdded ? Check : ShoppingCart;

  if (variant === "hero") {
    const heroButton = (
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        aria-busy={pending}
        className={cn(
          "flex items-center justify-center gap-3 px-8 h-14 rounded-full bg-[color:var(--primary)] text-primary-foreground text-lg font-bold shadow-[0_8px_20px_color-mix(in_srgb,var(--secondary)_40%,transparent)] hover:bg-[color:var(--primary)]/90 hover:shadow-[0_8px_25px_color-mix(in_srgb,var(--secondary)_60%,transparent)] transition-all duration-300 motion-reduce:transition-none disabled:opacity-80",
          FOCUS_RING,
          className
        )}
      >
        <Icon className={cn("w-6 h-6", pending && "animate-spin")} aria-hidden="true" />
        {justAdded ? "Added to cart" : "Add to Cart"}
      </button>
    );
    if (!showViewCart) return heroButton;
    return (
      <>
        {heroButton}
        {/* The "View cart" link grows in smoothly (grid rows 0fr -> 1fr) instead of popping in and shoving the page down. */}
        <div
          inert={!everAdded || undefined}
          className={cn("hidden grid-cols-1 transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none md:grid", everAdded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}
        >
          <div className="min-h-0 overflow-hidden">
            <Link href="/cart" className={cn("mt-2 inline-flex min-h-11 items-center rounded text-sm font-semibold text-primary-ink underline-offset-4 hover:underline", FOCUS_RING)}>
              View cart
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-busy={pending}
      aria-label={justAdded ? "Added to cart" : productName ? `Add ${productName} to cart` : "Add to cart"}
      className={cn(
        "relative z-20 flex items-center gap-2 px-4 h-11 rounded-full transition-all duration-300 motion-reduce:transition-none text-sm font-semibold shadow-md",
        justAdded
          ? "bg-[color:var(--secondary)]/15 text-foreground shadow-none border border-[color:var(--secondary)]/30"
          : "bg-[color:var(--primary)] text-primary-foreground hover:bg-[color:var(--primary)]/90 hover:shadow-[0_4px_12px_color-mix(in_srgb,var(--secondary)_30%,transparent)]",
        FOCUS_RING,
        className
      )}
    >
      <Icon size={15} className={cn(pending && "animate-spin")} aria-hidden="true" />
      <span className="hidden sm:inline-block">{justAdded ? "Added" : "Add"}</span>
    </button>
  );
}
