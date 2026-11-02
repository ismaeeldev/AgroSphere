"use client";

import React, { useMemo } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Shield, Rocket } from "lucide-react";
import { useCart } from "@/context/CartContext";

// Module 7.4: markup preserved; totals now come from the server-persisted cart. Changes:
//  - The CTA is the spec'd "Proceed to Checkout" (→ /checkout, Module 7.6) and is genuinely
//    DISABLED (disabled attribute + opacity-50 cursor-not-allowed), not merely inert, whenever the
//    cart is empty or a line is over current stock. The plan-flavoured line ("Start Pest
//    Protection", etc.) is kept as the CTA's caption.
//  - The mock discount box (hard-coded "FARMER10" 10% off + window.alert) is REMOVED: it changed
//    the displayed total with a discount the real checkout would never honour. Real discount-code
//    entry belongs to Module 7.6's checkout against Module 6.6's Discount model.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function CartSummary() {
  const router = useRouter();
  const { cart, totalPriceLabel, totalItems } = useCart();

  const planText = useMemo(() => {
    if (cart.length === 0) return "Start Building Plan";
    const hasPest = cart.some(i => i.role === 'pest');
    const hasFungal = cart.some(i => i.role === 'fungal');

    if (hasPest && hasFungal) return "Activate Full Protection";
    if (hasPest) return "Start Pest Protection";
    if (hasFungal) return "Start Fungal Defense";
    return "Activate Protection Plan";
  }, [cart]);

  const overStock = cart.some((i) => i.quantity > i.stock);
  const disabled = cart.length === 0 || overStock;
  const goToCheckout = () => {
    if (!disabled) router.push("/checkout");
  };

  return (
    <div className="mt-12 flex flex-col gap-4">
      {/* Desktop Summary Box (Hidden on mobile sticky) */}
      <div className="hidden sm:flex flex-col gap-6 p-6 rounded-3xl bg-card border border-border/80 shadow-md relative overflow-hidden">

        <div className="flex justify-between items-center relative z-10 text-sm">
          <span className="text-muted-foreground font-semibold uppercase tracking-wider text-xs">Items</span>
          <span className="font-bold text-foreground font-mono">{totalItems}</span>
        </div>

        <div className="h-px w-full bg-border/60" />

        <div className="flex justify-between items-end relative z-10">
          <span className="text-muted-foreground font-semibold uppercase tracking-wider text-xs">Estimated Total</span>
          <div className="flex flex-col items-end">
            <span className="font-heading text-3xl font-bold tracking-tight text-foreground font-mono">{totalPriceLabel}</span>
            <span className="text-xs text-muted-foreground mt-1">Shipping &amp; taxes calculated at checkout</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <motion.button
            type="button"
            onClick={goToCheckout}
            disabled={disabled}
            whileHover={disabled ? undefined : { scale: 1.01 }}
            whileTap={disabled ? undefined : { scale: 0.98 }}
            className={`relative w-full py-3.5 rounded-xl text-primary-foreground font-semibold text-base overflow-hidden group shadow-md bg-primary hover:bg-primary/95 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none cursor-pointer ${FOCUS_RING}`}
          >
            <div className="relative flex items-center justify-center gap-2">
              <Shield className="size-4" aria-hidden="true" />
              Proceed to Checkout
              <Rocket className="size-4 ml-1 opacity-70 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
            </div>
          </motion.button>
          <p className="text-center text-xs font-medium text-muted-foreground">
            {overStock ? "Reduce the highlighted quantities to continue" : planText}
          </p>
        </div>
      </div>

      {/* Mobile Sticky CTA */}
      <div className="sm:hidden fixed bottom-0 left-0 right-0 p-4 bg-white/95 backdrop-blur-xl border-t border-border z-50 animate-in slide-in-from-bottom-full duration-500 rounded-t-3xl shadow-[0_-10px_40px_rgba(0,0,0,0.1)]">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground font-bold uppercase">Plan Total</span>
            <span className="text-xl font-black text-foreground">{totalPriceLabel}</span>
          </div>
          <button
            type="button"
            onClick={goToCheckout}
            disabled={disabled}
            className={`flex-1 py-3.5 rounded-xl bg-gradient-to-r from-[color:var(--primary)] to-[color:var(--secondary)] text-white font-bold text-sm shadow-[0_5px_15px_color-mix(in_srgb,var(--secondary)_30%,transparent)] flex items-center justify-center gap-2 relative overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none ${FOCUS_RING}`}
          >
            <div className="absolute inset-0 bg-white/20 translate-y-full hover:translate-y-0 transition-transform duration-300" />
            <Shield className="w-4 h-4" aria-hidden="true" />
            Proceed to Checkout
          </button>
        </div>
      </div>
    </div>
  );
}
