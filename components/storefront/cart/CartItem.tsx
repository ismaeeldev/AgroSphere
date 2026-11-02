"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Minus, Plus, Trash2, ShieldCheck, Zap, Droplets, Bug, Leaf } from "lucide-react";
import { useCart, formatMoney, CartItem } from "@/context/CartContext";

// Module 7.4: markup preserved from the original client-only cart; what changed is what backs it
// (useCart() is now a view over the server-persisted cart) plus the spec'd stock-ceiling
// behaviour: the + button disables (opacity-50 cursor-not-allowed) once quantity reaches current
// Product.stock, with "Max available: {N}" shown beneath the stepper. Smart-tag badge
// (role icon/colour/label) is unchanged.

const roleIcons = {
  pest: <Bug className="w-4 h-4 text-destructive" aria-hidden="true" />,
  fungal: <Droplets className="w-4 h-4 text-purple-500" aria-hidden="true" />,
  growth: <Zap className="w-4 h-4 text-yellow-600" aria-hidden="true" />,
  weed: <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />,
  unknown: <ShieldCheck className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
};

const roleColors = {
  pest: "bg-destructive/10 text-destructive border-destructive/30",
  fungal: "bg-purple-50 text-purple-700 border-purple-200",
  growth: "bg-yellow-50 text-yellow-700 border-yellow-200",
  weed: "bg-secondary/10 text-primary border-secondary/30",
  unknown: "bg-muted text-foreground border-border",
};

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function CartItemCard({ item }: { item: CartItem }) {
  const { updateQuantity, removeFromCart } = useCart();
  const [isRemoving, setIsRemoving] = useState(false);

  const atMax = item.quantity >= item.stock;
  const overStock = item.quantity > item.stock;
  const lineTotalLabel = formatMoney((Math.round(item.price * 100) * item.quantity) / 100, item.currency);

  const handleRemove = () => {
    setIsRemoving(true);
    setTimeout(() => {
      // If the server removal fails the line is restored in the cart — un-hide the card too,
      // otherwise it stays invisible while still counted in the totals.
      void removeFromCart(item.id).then((ok) => {
        if (!ok) setIsRemoving(false);
      });
    }, 400);
  };

  return (
    <AnimatePresence>
      {!isRemoving && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.8, height: 0, marginTop: 0, marginBottom: 0, overflow: 'hidden' }}
          transition={{ duration: 0.4, ease: "backOut" }}
          className="group relative flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 rounded-2xl bg-white/70 backdrop-blur-xl border border-border/60 hover:border-[color:var(--secondary)]/30 transition-colors shadow-sm hover:shadow-[0_8px_30px_color-mix(in_srgb,var(--secondary)_10%,transparent)] overflow-hidden"
        >
          {/* Subtle trail glow effect on hover */}
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[color:var(--secondary)]/5 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-in-out pointer-events-none" />

          {/* Product Image */}
          <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-muted shrink-0 flex items-center justify-center p-2 border border-foreground/5">
            <div className="absolute inset-0 bg-gradient-to-br from-muted to-transparent z-0" />
            <div className="relative z-10 w-full h-full flex items-center justify-center">
              {item.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary) and next.config has no remotePatterns (same as 7.3's ProductCard)
                <img src={item.image} alt={item.name} width={80} height={80} loading="lazy" className="object-contain drop-shadow-sm mix-blend-multiply max-h-20" />
              ) : (
                <Leaf className="w-10 h-10 text-[color:var(--secondary)]/40" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Product Info */}
          <div className="flex-1 flex flex-col gap-1 w-full min-w-0">
            <div className="flex justify-between items-start gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-lg text-foreground group-hover:text-[color:var(--primary)] transition-colors break-words">{item.name}</h3>
                <div className={`mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${roleColors[item.role]}`}>
                  {roleIcons[item.role]}
                  <span className="uppercase tracking-wider text-[10px] font-bold">{item.role} Protection</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="font-bold text-foreground">{lineTotalLabel}</p>
                {item.quantity > 1 && <p className="text-xs text-muted-foreground">{item.priceLabel} each</p>}
              </div>
            </div>

            <p className="text-sm text-muted-foreground">{item.category}</p>

            {/* Actions */}
            <div className="flex items-center justify-between mt-3 w-full">
              {/* Quantity Controls */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-3 bg-muted rounded-full p-1 border border-border w-fit">
                  <button
                    type="button"
                    onClick={() => updateQuantity(item.id, item.quantity - 1)}
                    disabled={item.quantity <= 1}
                    aria-label={`Decrease quantity of ${item.name}`}
                    className={`w-9 h-9 max-md:min-h-11 flex items-center justify-center rounded-full bg-card shadow-sm disabled:shadow-none hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed text-foreground transition-colors ${FOCUS_RING}`}
                  >
                    <Minus className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div className="w-6 text-center overflow-hidden h-6 relative flex items-center justify-center" aria-live="polite">
                    <AnimatePresence mode="popLayout">
                      <motion.span
                        key={item.quantity}
                        initial={{ y: 20, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -20, opacity: 0 }}
                        transition={{ type: "spring", stiffness: 300, damping: 20 }}
                        className="absolute font-bold text-foreground"
                      >
                        <span className="sr-only">Quantity </span>
                        {item.quantity}
                      </motion.span>
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                    disabled={atMax}
                    aria-label={`Increase quantity of ${item.name}`}
                    className={`w-9 h-9 max-md:min-h-11 flex items-center justify-center rounded-full bg-card shadow-sm disabled:shadow-none hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed text-foreground transition-colors ${FOCUS_RING}`}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                {atMax && (
                  <p className={`text-xs font-semibold ${overStock ?"text-destructive":"text-amber-700"}`}>
                    Max available: {item.stock}
                    {overStock && " — please reduce the quantity"}
                  </p>
                )}
              </div>

              {/* Remove Button */}
              <button
                type="button"
                onClick={handleRemove}
                aria-label={`Remove ${item.name} from cart`}
                className={`text-muted-foreground hover:text-destructive p-2.5 rounded-full hover:bg-destructive/10 transition-colors ${FOCUS_RING}`}
              >
                <Trash2 className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
