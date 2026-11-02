"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, Leaf, ShoppingCart, X } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CartProvider, useCart, type CartItem } from "@/context/CartContext";
import { CartItemCard } from "@/components/storefront/cart/CartItem";
import { RecommendationStrip, type CartRecommendation } from "@/components/storefront/cart/RecommendationStrip";
import { CartSummary } from "@/components/storefront/cart/CartSummary";

// Module 7.4 — the ORIGINAL /cart page markup (formerly app/(storefront)/cart/page.tsx, a
// "use client" page over the client-only CartContext), relocated here unchanged in structure.
// page.tsx is now a Server Component that reads the persisted cart, runs removeStaleCartItems on
// every load, and hands the result to this view inside a CartProvider seeded with the real cart.
//
// Changes vs. the original markup (all spec'd by 7.4's UI Reference):
//  - the consolidated stale-item removal Alert above the line items (one Alert, however many
//    items were removed; dismissible; NOT a toast);
//  - the empty state is the shared EmptyState (ShoppingCart / "Your cart is empty" /
//    "Browse products to get started" / Browse Products → /products) — shown also when the cart
//    became empty BECAUSE of stale removal, so there is never an empty list beside a live CTA.

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function StaleItemsAlert({ names, onDismiss }: { names: string[]; onDismiss: () => void }) {
  return (
    <Alert variant="warning" className="pr-12">
      <AlertTriangle aria-hidden="true" />
      {names.length === 1 ? (
        <AlertDescription className="text-amber-900 dark:text-amber-100">
          <p>
            <strong>{names[0]}</strong> is no longer available and was removed from your cart.
          </p>
        </AlertDescription>
      ) : (
        <>
          <AlertTitle>Some items are no longer available</AlertTitle>
          <AlertDescription className="text-amber-900 dark:text-amber-100">
            <p>{joinNames(names)} are no longer available and were removed from your cart.</p>
          </AlertDescription>
        </>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="absolute right-2 top-2 inline-flex h-9 max-md:min-h-11 w-9 items-center justify-center rounded-full text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/40 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </Alert>
  );
}

function CartContent({
  recommendations,
  removedProductNames,
}: {
  recommendations: CartRecommendation[];
  removedProductNames: string[];
}) {
  const router = useRouter();
  const { cart } = useCart();

  // The notice survives later refreshes (each mutation re-runs the page, whose fresh
  // removeStaleCartItems pass returns [] — that must not silently clear an unread notice); new
  // removals are folded into the SAME single alert. Only the farmer's dismiss clears it.
  const [notice, setNotice] = useState<string[]>(removedProductNames);
  const [seenRemoved, setSeenRemoved] = useState(removedProductNames);
  if (removedProductNames !== seenRemoved) {
    setSeenRemoved(removedProductNames);
    if (removedProductNames.length > 0) {
      setNotice((prev) => Array.from(new Set([...prev, ...removedProductNames])));
    }
  }

  // Dynamic Plan Title logic
  const planTitle = useMemo(() => {
    if (cart.length === 0) return "Your Protection Plan";

    const roles = new Set(cart.map(i => i.role));
    if (roles.has("pest") && roles.has("fungal") && roles.has("growth")) {
      return "Complete Crop Mastery";
    }
    if (roles.has("pest") && roles.has("fungal")) {
      return "Advanced Defense Strategy";
    }
    if (roles.has("pest")) {
      return "Pest Elimination Plan";
    }
    if (roles.has("fungal")) {
      return "Fungal Immunity Plan";
    }
    if (roles.has("growth")) {
      return "Explosive Growth Plan";
    }
    return "Balanced Crop Protection";
  }, [cart]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-muted pb-32 pt-28">
      <div className="pointer-events-none absolute -left-[10%] -top-[10%] h-1/2 w-1/2 rounded-full bg-secondary/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-[10%] top-[30%] h-[40%] w-[40%] rounded-full bg-secondary/10 blur-3xl" />

      <Container className="relative z-10">

        {/* Header Section */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-10 text-center sm:text-left flex flex-col items-center sm:items-start"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-card border border-border mb-4 shadow-sm">
            <Leaf className="w-4 h-4 text-[color:var(--secondary)]" aria-hidden="true" />
            <span className="text-sm font-bold text-foreground tracking-wide uppercase">AI Optimized</span>
          </div>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-foreground tracking-tight mb-3">
            {planTitle.split(' ').slice(0, -1).join(' ')}{" "}
            <span className="text-[color:var(--secondary)]">{planTitle.split(' ').slice(-1)}</span>
          </h1>
          <p className="text-lg text-muted-foreground font-medium max-w-2xl">
            Smart solutions tailored specifically for your crops&apos; unique immediate needs.
          </p>
        </motion.div>

        {/* Stale-item removal notice — ONE consolidated Alert, above the line items. */}
        {notice.length > 0 && (
          <div className="mb-6">
            <StaleItemsAlert names={notice} onDismiss={() => setNotice([])} />
          </div>
        )}

        {/* Empty State vs Content */}
        <AnimatePresence mode="wait">
          {cart.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="rounded-3xl bg-white/70 border border-border backdrop-blur-xl shadow-sm"
            >
              <EmptyState
                icon={ShoppingCart}
                title="Your cart is empty"
                description="Browse products to get started"
                action={{ label: "Browse Products", onClick: () => router.push("/products") }}
              />
            </motion.div>
          ) : (
            <motion.div
              key="content"
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              {/* Left Column: Product List */}
              <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-4">
                <div className="flex items-center justify-between px-2 mb-2">
                  <h2 className="text-lg font-black text-foreground">Active Solutions ({cart.length})</h2>
                </div>

                <div className="flex flex-col gap-4">
                  <AnimatePresence mode="popLayout">
                    {cart.map(item => (
                      <CartItemCard key={item.id} item={item} />
                    ))}
                  </AnimatePresence>
                </div>

                {/* Recommendations */}
                <RecommendationStrip recommendations={recommendations} />
              </div>

              {/* Right Column: Timeline & Summary (Insights removed per request) */}
              <div className="lg:col-span-5 xl:col-span-4 flex flex-col">
                <div className="sticky top-24 flex flex-col gap-6">
                  {/* CartSummary is now the primary card */}
                  <CartSummary />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </Container>
    </div>
  );
}

export function CartView({
  items,
  currency,
  recommendations,
  removedProductNames,
}: {
  items: CartItem[];
  currency: string;
  recommendations: CartRecommendation[];
  removedProductNames: string[];
}) {
  return (
    <CartProvider initialCart={items} currency={currency}>
      <CartContent recommendations={recommendations} removedProductNames={removedProductNames} />
    </CartProvider>
  );
}
