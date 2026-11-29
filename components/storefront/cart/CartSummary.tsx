"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Shield, Rocket } from "lucide-react";
import { formatMoney, useCart } from "@/context/CartContext";
import { belowMinimumOrder, minimumOrderMessage } from "@/lib/store-policies/shared";

// Module 7.4: markup preserved; totals now come from the server-persisted cart. Changes:
//  - The CTA is the spec'd "Proceed to Checkout" (→ /checkout, Module 7.6) and is genuinely
//    DISABLED (disabled attribute + opacity-50 cursor-not-allowed), not merely inert, whenever the
//    cart is empty or a line is over current stock. The plan-flavoured line ("Start Pest
//    Protection", etc.) is kept as the CTA's caption.
//  - The mock discount box (hard-coded "FARMER10" 10% off + window.alert) is REMOVED: it changed
//    the displayed total with a discount the real checkout would never honour. Real discount-code
//    entry belongs to Module 7.6's checkout against Module 6.6's Discount model.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function CartSummary({ bundleTotal = 0, bundleCount = 0, bundleBlocked = false, bundleCurrency = "USD", paymentsPaused = false, minimumOrder = null, leadTime = null }: { bundleTotal?: number; bundleCount?: number; bundleBlocked?: boolean; bundleCurrency?: string; paymentsPaused?: boolean; minimumOrder?: number | null; leadTime?: string | null } = {}) {
  const router = useRouter();
  const { cart, totalPriceLabel: productTotalLabel, totalPrice, totalItems: productItems, pendingIds } = useCart();
  // Module 12.3: bundle lines add Bundle.price x quantity (minor units) to the product total.
  const totalPriceLabel = bundleCount > 0 ? formatMoney((Math.round(totalPrice * 100) + Math.round(bundleTotal * 100)) / 100, cart[0]?.currency ?? bundleCurrency) : productTotalLabel;
  const totalItems = productItems + bundleCount;

  const planText = (() => {
    return "Secure payment with Stripe";
  })();

  const overStock = cart.some((i) => i.quantity > i.stock);
  const hasUnsellable = cart.some((i) => i.sellable === false); // F-2123: checkout would refuse it
  // SF2: the tenant's minimum order (checked again on the server at checkout).
  const cartCurrency = cart[0]?.currency ?? bundleCurrency;
  const netNow = (Math.round(totalPrice * 100) + Math.round(bundleTotal * 100)) / 100;
  const minCheck = belowMinimumOrder(netNow, minimumOrder);
  const minMessage = minCheck.below && minimumOrder ? minimumOrderMessage(minimumOrder, minCheck.shortBy, (n) => formatMoney(n, cartCurrency)) : null;
  const disabled = (cart.length === 0 && bundleCount === 0) || overStock || hasUnsellable || bundleBlocked || paymentsPaused || minCheck.below || pendingIds.size > 0; // never head to checkout mid-mutation
  const goToCheckout = () => {
    if (!disabled) router.push("/checkout");
  };

  return (
    <div className="flex flex-col gap-4 lg:mt-12">
      {/* Desktop Summary Box (Hidden on mobile sticky) */}
      <div className="hidden sm:flex flex-col gap-6 p-6 rounded-[28px] bg-card border border-border/70 shadow-[0_24px_52px_-30px_rgba(15,42,20,0.5)] relative overflow-hidden">

        <div className="flex justify-between items-center relative z-10 text-sm">
          <span className="text-muted-foreground font-semibold uppercase tracking-wider text-xs">Items</span>
          <span className="font-bold text-foreground font-mono">{totalItems}</span>
        </div>

        <div className="h-px w-full bg-border/60" />

        {/* SF-B design pass: label and amount share one baseline row; the notes sit full width below (was a cramped right column that wrapped "Estimated total" beside the delivery text). */}
        <div className="flex flex-col gap-2 relative z-10">
          <div className="flex justify-between items-baseline gap-3">
            <span className="text-muted-foreground font-semibold uppercase tracking-wider text-xs">Estimated total</span>
            <span key={totalPriceLabel} className="animate-in fade-in-0 slide-in-from-bottom-1 text-4xl font-extrabold tabular-nums tracking-tight text-foreground duration-300 motion-reduce:animate-none">{totalPriceLabel}</span>
          </div>
          <span className="text-xs text-muted-foreground">Shipping &amp; taxes calculated at checkout</span>
          {leadTime && <span className="text-xs text-muted-foreground" data-testid="cart-lead-time">Delivery: {leadTime}</span>}
        </div>

        <div className="flex flex-col gap-2">
          <motion.button
            type="button"
            onClick={goToCheckout}
            disabled={disabled}
            whileHover={disabled ? undefined : { scale: 1.01 }}
            whileTap={disabled ? undefined : { scale: 0.98 }}
            className={`relative w-full py-4 rounded-2xl text-primary-foreground font-bold text-base overflow-hidden group shadow-lg shadow-primary/25 bg-primary hover:bg-primary/95 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none cursor-pointer ${FOCUS_RING}`}
          >
            <div className="relative flex items-center justify-center gap-2">
              <Shield className="size-4" aria-hidden="true" />
              {paymentsPaused ? "Checkout opens soon" : "Proceed to Checkout"}
              {!paymentsPaused && <Rocket className="size-4 ml-1 opacity-70 group-hover:opacity-100 transition-opacity" aria-hidden="true" />}
            </div>
          </motion.button>
          <p className="text-center text-xs font-medium text-muted-foreground">
            {paymentsPaused ? "Online payment opens soon. Your cart is saved." : minMessage ? minMessage : overStock || bundleBlocked ? "Fix the highlighted items to continue" : planText}
          </p>
        </div>
      </div>

      {/* Mobile Sticky CTA */}
      <div className="sm:hidden fixed bottom-0 left-0 right-0 p-4 pr-20 bg-card/95 backdrop-blur-xl border-t border-border z-50 animate-in slide-in-from-bottom-full duration-500 rounded-t-3xl shadow-[0_-10px_40px_rgba(0,0,0,0.1)]">
        {(minMessage || paymentsPaused) && (
          <p className="mb-2 text-xs font-medium text-muted-foreground" data-testid="cart-mobile-note">
            {paymentsPaused ? "Online payment opens soon. Your cart is saved." : minMessage}
          </p>
        )}
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground font-bold uppercase">Total</span>
            <span className="text-xl font-black text-foreground">{totalPriceLabel}</span>
          </div>
          <button
            type="button"
            onClick={goToCheckout}
            disabled={disabled}
            className={`flex-1 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-[0_5px_15px_color-mix(in_srgb,var(--secondary)_30%,transparent)] flex items-center justify-center gap-2 relative overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none ${FOCUS_RING}`}
          >
            <div className="absolute inset-0 bg-card/20 translate-y-full hover:translate-y-0 transition-transform duration-300" />
            <Shield className="w-4 h-4" aria-hidden="true" />
            {paymentsPaused ? "Checkout opens soon" : "Proceed to Checkout"}
          </button>
        </div>
      </div>
    </div>
  );
}
