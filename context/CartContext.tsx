"use client";

import React, { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { actionError, actionLoading, actionSuccess } from "@/lib/storefront/action-toast";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import type { CartRole, CartStrength } from "@/lib/cart/smart-tags";
import { addToCartAction } from "@/app/(storefront)/products/actions";
import { removeCartItemAction, updateCartItemQuantityAction } from "@/app/(storefront)/cart/actions";

// ============================================================================================
// Module 7.4 — CartContext is now a thin CLIENT VIEW over the server-persisted cart
// (lib/cart/cart.ts), not a store of its own. The original client-only, demo-seeded state (reset
// on every page load) is gone: the source of truth is the Cart/CartItem rows, read on the server
// (app/(storefront)/cart/page.tsx) and handed in as `initialCart`; every mutation is a server
// action, followed by router.refresh() so the server-rendered navbar badge, totals and the
// stale-item check all re-run against the database.
//
// The CONSUMED API is kept (cart, addToCart, removeFromCart, updateQuantity, totalItems,
// totalPrice + the CartItem shape with its role/strength/coverage smart tags), so
// CartItemCard / CartSummary / RecommendationStrip and the legacy pages keep calling it the same
// way. Removed: the demo seed, `clearCart` (no caller), and 7.3's interim `addProductToCart`
// (AddToCartButton's server action now performs the write itself).
//
// The layout mounts a provider with no initialCart (so legacy pages' useCart().addToCart works
// anywhere); /cart mounts a nested provider seeded with the real cart, which its components read.
// ============================================================================================

export interface CartItem {
  /** Product id (one line per product per cart). */
  id: string;
  name: string;
  price: number;
  priceLabel: string;
  currency: string;
  image: string;
  category: string;
  quantity: number;
  /** Current Product.stock — the quantity stepper's ceiling. */
  stock: number;
  /** F-2123: false when checkout would refuse the line (for example a restricted product whose label was removed). */
  sellable?: boolean;
  /** Module 12.4 (display only): volume-tier unit price at the server-rendered quantity. */
  volumeUnitPrice?: number | null;
  /** Module 12.4: plan-gated tiers so the displayed unit price is recomputed on every optimistic quantity change. */
  volumeTiers?: { minQty: number; price: number }[];
  /** Cart-line product ids are unique; used by the group-order form. */
  // Smart tags
  role: CartRole;
  strength: CartStrength;
  coverage: string[];
}

/** Same pure resolver the server uses: a quantity change re-resolves the tier (up AND down). */
function withQuantity(i: CartItem, quantity: number): CartItem {
  return i.volumeTiers ? { ...i, quantity, volumeUnitPrice: volumeUnitPriceOrNull(i.price, i.volumeTiers, quantity, true) } : { ...i, quantity };
}

interface CartContextType {
  cart: CartItem[];
  addToCart: (productId: string) => Promise<void>;
  /** Resolves false if the removal failed and the line was restored. */
  removeFromCart: (productId: string) => Promise<boolean>;
  updateQuantity: (productId: string, newQuantity: number) => void;
  totalItems: number;
  totalPrice: number;
  totalPriceLabel: string;
  /** Product ids with a mutation in flight (for per-line busy state). */
  pendingIds: ReadonlySet<string>;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export const CartProvider: React.FC<{
  children: React.ReactNode;
  initialCart?: CartItem[];
  currency?: string;
}> = ({ children, initialCart, currency = "USD" }) => {
  const router = useRouter();
  // `base` = the last server truth (the page's snapshot, or a mutation's confirmed result).
  // `overrides` = optimistic values for lines with a mutation in flight (number = quantity,
  // null = removed). The rendered cart is base + overrides, so a router.refresh() snapshot that
  // lands mid-mutation (from another line's action, or an earlier click's refresh) can NOT revert
  // an in-flight optimistic value or resurrect a line being removed.
  const [base, setBase] = useState<CartItem[]>(initialCart ?? []);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, number | null>>(new Map());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  // Re-sync with the server's cart whenever a refresh hands us a new snapshot ("derive state
  // from props" during render — no effect, so there is no frame showing the stale list).
  const [seenInitial, setSeenInitial] = useState(initialCart);
  if (initialCart !== seenInitial) {
    setSeenInitial(initialCart);
    setBase(initialCart ?? []);
  }

  // Cross-tab sync: the navbar badge is server-rendered, so a tab that was in the background while
  // another tab changed the cart would show a stale count. Refresh (throttled) when the tab becomes
  // visible again. Only the layout-level provider (no initialCart) does this, so /cart never doubles up.
  const lastSync = useRef(0);
  const isLayoutProvider = initialCart === undefined;
  useEffect(() => {
    if (!isLayoutProvider) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastSync.current < 15000) return;
      lastSync.current = now;
      startTransition(() => router.refresh());
    };
    lastSync.current = Date.now();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isLayoutProvider, router]);

  const cart = useMemo(() => {
    if (overrides.size === 0) return base;
    const out: CartItem[] = [];
    for (const i of base) {
      if (!overrides.has(i.id)) out.push(i);
      else {
        const q = overrides.get(i.id);
        if (q != null) out.push(q === i.quantity ? i : withQuantity(i, q));
      }
    }
    return out;
  }, [base, overrides]);

  // Per-line request sequence: a slower, OLDER response must never overwrite the optimistic value
  // of a newer click (rapid +/+/+ on the stepper).
  const seq = useRef(new Map<string, number>());
  const nextSeq = (id: string) => {
    const n = (seq.current.get(id) ?? 0) + 1;
    seq.current.set(id, n);
    return n;
  };
  const setBusy = useCallback((id: string, busy: boolean) => {
    setPending((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const setOverride = useCallback((id: string, value: number | null | undefined) => {
    setOverrides((prev) => {
      const next = new Map(prev);
      if (value === undefined) next.delete(id);
      else next.set(id, value);
      return next;
    });
  }, []);

  const addToCart = useCallback(
    async (productId: string) => {
      setBusy(productId, true);
      const tid = actionLoading("Adding to your cart...");
      try {
        const result = await addToCartAction(productId);
        if (!result.ok) {
          actionError(result.message, tid);
        } else if (result.quantity > 1) {
          actionSuccess(cartToasts.increaseQuantity.success(result.item.name), "cart", tid);
        } else {
          actionSuccess(cartToasts.add.success(result.item.name), "cart", tid);
        }
        // Clear busy in the SAME transition as the refresh, so the spinner holds until the new
        // snapshot (with the added line) commits — no frame where the "+" is live again but the
        // item is not yet in the cart (which invited a double-add).
        startTransition(() => {
          setBusy(productId, false);
          router.refresh();
        });
      } catch {
        setBusy(productId, false);
        actionError("Couldn't add to cart. Check your connection and try again.", tid);
      }
    },
    [router, setBusy]
  );

  const removeFromCart = useCallback(
    async (productId: string): Promise<boolean> => {
      const line = cart.find((i) => i.id === productId);
      nextSeq(productId);
      setOverride(productId, null);
      setBusy(productId, true);
      try {
        const { removed } = await removeCartItemAction(productId);
        if (!removed) {
          // Nothing was removed server-side: tell the shopper and resync from the server instead of silently dropping the line.
          toast.error("Couldn't remove that item. Please try again.", { duration: TOAST_DURATION.error });
          startTransition(() => {
            setOverride(productId, undefined);
            setBusy(productId, false);
            router.refresh();
          });
          return false;
        }
        if (line) actionSuccess(cartToasts.remove.success(line.name), "removed");
        setBase((prev) => prev.filter((i) => i.id !== productId));
        startTransition(() => {
          setOverride(productId, undefined);
          setBusy(productId, false);
          router.refresh();
        });
        return true;
      } catch {
        // Roll back ONLY this line (other lines' newer state is untouched).
        setOverride(productId, undefined);
        setBusy(productId, false);
        toast.error("Couldn't remove that item — check your connection and try again.", { duration: TOAST_DURATION.error });
        return false;
      }
    },
    [cart, router, setBusy, setOverride]
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      const line = cart.find((i) => i.id === productId);
      if (!line || quantity < 1) return;
      const target = Math.min(quantity, Math.max(line.stock, 1));
      const mine = nextSeq(productId);
      setOverride(productId, target);
      setBusy(productId, true);
      updateCartItemQuantityAction(productId, target)
        .then((result) => {
          if (seq.current.get(productId) !== mine) return; // a newer click owns this line now
          if (!result.ok) {
            // base still holds the last server value — dropping the override IS the rollback.
            toast.error(result.message, { duration: TOAST_DURATION.error });
          } else {
            setBase((prev) =>
              prev.map((i) => (i.id === productId ? { ...withQuantity(i, result.quantity), volumeUnitPrice: result.volumeUnitPrice, stock: result.maxAvailable } : i))
            );
          }
          startTransition(() => {
            setOverride(productId, undefined);
            setBusy(productId, false);
            router.refresh();
          });
        })
        .catch(() => {
          if (seq.current.get(productId) !== mine) return;
          setOverride(productId, undefined);
          setBusy(productId, false);
          toast.error("Couldn't update the quantity — check your connection and try again.", { duration: TOAST_DURATION.error });
        });
    },
    [cart, router, setBusy, setOverride]
  );

  const totalItems = useMemo(() => cart.reduce((total, item) => total + item.quantity, 0), [cart]);
  const totalPrice = useMemo(
    () => cart.reduce((total, item) => total + Math.round((item.volumeUnitPrice ?? item.price) * 100) * item.quantity, 0) / 100,
    [cart]
  );
  const totalPriceLabel = useMemo(() => formatMoney(totalPrice, currency), [totalPrice, currency]);

  const value: CartContextType = {
    cart,
    addToCart,
    removeFromCart,
    updateQuantity,
    totalItems,
    totalPrice,
    totalPriceLabel,
    pendingIds: pending,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
};
