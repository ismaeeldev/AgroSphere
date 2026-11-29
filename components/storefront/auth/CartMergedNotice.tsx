"use client";

import { useEffect } from "react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";

// Module 7.5 — one-shot "Your cart items have been saved to your account" notice (Module 7.4's
// contract: shown only when mergeCartOnLogin returned { merged: true }). The login/signup pages
// set this sessionStorage flag right before their hard navigation (a toast fired before
// window.location.href would be destroyed by the page unload); the next Storefront page shows it once.
export const CART_MERGED_FLAG = "agrosphere.cart-merged";

export function CartMergedNotice() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(CART_MERGED_FLAG) !== "1") return;
      sessionStorage.removeItem(CART_MERGED_FLAG);
      toast.success("Your cart items have been saved to your account", { duration: TOAST_DURATION.success });
    } catch {
      /* storage unavailable (private mode) — the notice is a nicety, never required */
    }
  }, []);
  return null;
}
