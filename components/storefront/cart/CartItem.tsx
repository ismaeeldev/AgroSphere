"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { toast } from "@/lib/toast";
import { Minus, Plus, Trash2, ShieldCheck, Zap, Droplets, Bug, Leaf, Heart } from "lucide-react";
import { TOAST_DURATION } from "@/lib/toasts";
import { toggleWishlistAction } from "@/app/(storefront)/products/actions";
import { useCart, formatMoney, CartItem } from "@/context/CartContext";
import { describeVolumeResolution } from "@/lib/pricing/volume-pricing";
import { shouldOfferQuote, quoteRequestHref } from "@/lib/support-inbox/quote";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { SafeImg } from "@/components/storefront/sections/SafeImg";

// Module 7.4: markup preserved from the original client-only cart; what changed is what backs it
// (useCart() is now a view over the server-persisted cart) plus the spec'd stock-ceiling
// behaviour: the + button disables (opacity-50 cursor-not-allowed) once quantity reaches current
// Product.stock, with "Max available: {N}" shown beneath the stepper. Smart-tag badge
// (role icon/colour/label) is unchanged.

const roleIcons = {
  pest: <Bug className="w-4 h-4 text-destructive" aria-hidden="true" />,
  fungal: <Droplets className="w-4 h-4 text-primary-ink" aria-hidden="true" />,
  growth: <Zap className="w-4 h-4 text-accent" aria-hidden="true" />,
  weed: <ShieldCheck className="w-4 h-4 text-primary-ink" aria-hidden="true" />,
  unknown: <ShieldCheck className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
};

const roleColors = {
  pest: "bg-destructive/10 text-destructive border-destructive/30",
  fungal: "bg-primary/10 text-primary-ink border-primary/20",
  growth: "bg-accent/15 text-accent-foreground border-accent/30",
  weed: "bg-secondary/10 text-primary-ink border-secondary/30",
  unknown: "bg-muted text-foreground border-border",
};

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function CartItemCard({ item }: { item: CartItem }) {
  const { updateQuantity, removeFromCart, pendingIds } = useCart();
  const [isRemoving, setIsRemoving] = useState(false);
  const [saving, setSaving] = useState(false);

  const atMax = item.quantity >= item.stock;
  const overStock = item.quantity > item.stock;
  const unit = item.volumeUnitPrice ?? item.price;
  const lineTotalLabel = formatMoney((Math.round(unit * 100) * item.quantity) / 100, item.currency);

  const pendingLine = pendingIds.has(item.id);
  const resolution = item.volumeUnitPrice != null && item.volumeTiers ? describeVolumeResolution(item.price, item.volumeTiers, item.quantity, (n) => formatMoney(n, item.currency)) : null;

  const handleRemove = () => {
    if (isRemoving) return; // double-click guard: one removal request per line
    setIsRemoving(true);
    setTimeout(() => {
      // If the server removal fails the line is restored in the cart — un-hide the card too,
      // otherwise it stays invisible while still counted in the totals.
      void removeFromCart(item.id).then((ok) => {
        if (!ok) setIsRemoving(false);
      });
    }, 400);
  };

  // SF2 "save for later": the line moves to the wishlist (guests are asked to sign in and keep the line).
  const saveForLater = async () => {
    if (saving || isRemoving) return;
    setSaving(true);
    try {
      const r = await toggleWishlistAction({ productId: item.id, desired: true });
      if (r && "ok" in r && r.ok) {
        toast.success(`${item.name} was saved to your wishlist.`, { duration: TOAST_DURATION.success });
        await removeFromCart(item.id);
      } else if (r && "error" in r && r.error === "sign_in_required") {
        toast.info("Sign in to save items for later.", { duration: TOAST_DURATION.info, action: { label: "Sign in", onClick: () => window.location.assign("/login?returnTo=/cart") } });
      } else {
        toast.error(("message" in r && r.message) || "We couldn't save that item. Please try again.", { duration: TOAST_DURATION.error });
      }
    } catch {
      toast.error("We couldn't save that item. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {!isRemoving && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.8, height: 0, marginTop: 0, marginBottom: 0, overflow: 'hidden' }}
          transition={{ duration: 0.4, ease: "backOut" }}
          className="group relative flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 rounded-2xl bg-card/70 backdrop-blur-xl border border-border/60 hover:border-[color:var(--secondary)]/30 transition-colors shadow-sm hover:shadow-[0_8px_30px_color-mix(in_srgb,var(--secondary)_10%,transparent)] overflow-hidden"
        >
          {/* Subtle trail glow effect on hover */}
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[color:var(--secondary)]/5 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-in-out pointer-events-none" />

          {/* Product Image */}
          <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-muted shrink-0 flex items-center justify-center p-2 border border-foreground/5">
            <div className="absolute inset-0 bg-gradient-to-br from-muted to-transparent z-0" />
            <div className="relative z-10 w-full h-full flex items-center justify-center">
              {item.image ? (
                // F-2178: a broken image shows the leaf placeholder instead of the browser's broken-image icon (SafeImg, no bare img).
                <SafeImg fallback={<Leaf className="size-10 text-muted-foreground/40" aria-hidden="true" />} src={deliveryImageUrl(item.image, 80) ?? item.image} alt={item.name} width={80} height={80} loading="lazy" className="object-contain drop-shadow-sm mix-blend-multiply max-h-20" />
              ) : (
                <Leaf className="w-10 h-10 text-[color:var(--secondary)]/40" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Product Info */}
          <div className="flex-1 flex flex-col gap-1 w-full min-w-0">
            <div className="flex justify-between items-start gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-lg text-foreground group-hover:text-primary-ink transition-colors break-words">
                  <Link href={`/products/${encodeURIComponent(item.id)}`} className={`rounded-sm hover:underline underline-offset-4 ${FOCUS_RING}`}>
                    {item.name}
                  </Link>
                </h3>
                <div className={`mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${roleColors[item.role]}`}>
                  {roleIcons[item.role]}
                  <span className="uppercase tracking-wider text-[11px] font-bold">{item.role} Protection</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className={`font-bold text-foreground ${pendingLine ? "opacity-60" : ""}`} aria-busy={pendingLine}>{lineTotalLabel}</p>
                {item.volumeUnitPrice != null ? (
                  <p className="text-xs text-muted-foreground">
                    <span className="line-through">{item.priceLabel}</span> {formatMoney(item.volumeUnitPrice, item.currency)} each (volume price)
                  </p>
                ) : (
                  item.quantity > 1 && <p className="text-xs text-muted-foreground">{item.priceLabel} each</p>
                )}
                {resolution?.note && <p className="mt-0.5 text-xs text-primary-ink" data-testid="volume-resolution-note">{resolution.note}</p>}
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
                    className={`w-9 h-9 max-md:min-h-11 max-md:min-w-11 flex items-center justify-center rounded-full bg-card shadow-sm disabled:shadow-none hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed text-foreground transition-colors ${FOCUS_RING}`}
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
                    className={`w-9 h-9 max-md:min-h-11 max-md:min-w-11 flex items-center justify-center rounded-full bg-card shadow-sm disabled:shadow-none hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed text-foreground transition-colors ${FOCUS_RING}`}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                {shouldOfferQuote(item.quantity) && (
                  <p className="text-xs">
                    Need more than {item.quantity}?{" "}
                    <Link href={quoteRequestHref(item.name, item.quantity)} className="font-semibold text-primary-ink underline underline-offset-4">Request a quote</Link>
                  </p>
                )}
                {item.sellable === false && (
                  <p className="text-xs font-semibold text-destructive">No longer available. Remove it to check out.</p>
                )}
                {atMax && (
                  <p className={`text-xs font-semibold ${overStock ?"text-destructive":"text-foreground"}`}>
                    Max available: {item.stock}
                    {overStock && " — please reduce the quantity"}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={saveForLater}
                disabled={saving}
                aria-busy={saving}
                aria-label={`Save ${item.name} for later`}
                className={`inline-flex items-center justify-center gap-1.5 max-md:min-h-11 rounded-full px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-primary-ink hover:bg-primary/10 transition-colors disabled:opacity-50 ${FOCUS_RING}`}
              >
                <Heart className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Save for later</span>
              </button>
              {/* Remove Button */}
              <button
                type="button"
                onClick={handleRemove}
                aria-label={`Remove ${item.name} from cart`}
                className={`inline-flex items-center justify-center max-md:min-h-11 max-md:min-w-11 text-muted-foreground hover:text-destructive p-2.5 rounded-full hover:bg-destructive/10 transition-colors ${FOCUS_RING}`}
              >
                <Trash2 className="w-5 h-5" aria-hidden="true" />
              </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
