"use client";

import type { ReactNode } from "react";
import { PriceChangeNotice, type PriceNotice } from "@/components/storefront/PriceChangeNotice";

import React, { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, ShoppingCart, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { actionSuccess } from "@/lib/storefront/action-toast";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { Container } from "@/components/shared/Container";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { EmptyState } from "@/components/shared/EmptyState";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CartProvider, useCart, type CartItem } from "@/context/CartContext";
import { CartItemCard } from "@/components/storefront/cart/CartItem";
import { RecommendationStrip, type CartRecommendation } from "@/components/storefront/cart/RecommendationStrip";
import { GroupOrderForm } from "@/components/storefront/cart/GroupOrderForm";
import { CartSummary } from "@/components/storefront/cart/CartSummary";
import { BundleCartLines, bundleLinesBlockCheckout, bundleLinesTotal } from "@/components/storefront/cart/BundleCartLines";
import { acknowledgePriceChangeAction, removeBundleCartItemAction, updateBundleCartQuantityAction } from "@/app/(storefront)/cart/actions";
import type { CartBundleView } from "@/lib/bundles/server";
import { PaymentsPausedNotice } from "@/components/storefront/checkout/PaymentsPausedNotice";
import type { SupportContact } from "@/lib/checkout/readiness";

export type CartPolicies = { minimumOrderAmount: number | null; deliveryLeadTime: string | null };
export type CartPaymentsPaused = { storeName: string; support: SupportContact; nearbyHelp: boolean };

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
        <AlertDescription className="text-foreground">
          <p>
            <strong>{names[0]}</strong> is no longer available and was removed from your cart.
          </p>
        </AlertDescription>
      ) : (
        <>
          <AlertTitle>Some items are no longer available</AlertTitle>
          <AlertDescription className="text-foreground">
            <p>{joinNames(names)} are no longer available and were removed from your cart.</p>
          </AlertDescription>
        </>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="absolute right-2 top-2 inline-flex h-9 max-md:min-h-11 max-md:min-w-11 w-9 items-center justify-center rounded-full text-foreground hover:bg-warning/20 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </Alert>
  );
}

function CartContent({
  priceNotices,
  recommendations,
  removedProductNames,
  bundleLines,
  paymentsPaused,
  policies,
  banner,
  above,
  below,
}: {
  banner?: ReactNode;
  above?: ReactNode;
  below?: ReactNode;
  priceNotices: PriceNotice[];
  recommendations: CartRecommendation[];
  removedProductNames: string[];
  bundleLines: CartBundleView[];
  paymentsPaused?: CartPaymentsPaused | null;
  policies?: CartPolicies;
}) {
  const router = useRouter();
  const { cart } = useCart();

  // F-2104: a dismissed price notice is hidden at once and its line's baseline is rebased on the server. Keyed by product and the new price, so a later change shows again.
  const [dismissedPrices, setDismissedPrices] = useState<string[]>([]);
  const visiblePriceNotices = priceNotices.filter((n) => !dismissedPrices.includes(`${n.productId}|${n.to}`));
  const dismissPriceNotice = (productId: string) => {
    const n = priceNotices.find((x) => x.productId === productId);
    if (!n) return;
    setDismissedPrices((prev) => [...prev, `${n.productId}|${n.to}`]);
    void acknowledgePriceChangeAction(productId);
  };

  // Module 12.3: bundle lines are server-rendered state; mutations go through server actions and the
  // page is refreshed so availability is re-read live (nothing about availability is cached here).
  const [bundles, setBundles] = useState<CartBundleView[]>(bundleLines);
  const [seenBundles, setSeenBundles] = useState(bundleLines);
  if (bundleLines !== seenBundles) {
    setSeenBundles(bundleLines);
    setBundles(bundleLines);
  }
  const [pendingBundle, setPendingBundle] = useState<string | null>(null);
  const [bundleErrors, setBundleErrors] = useState<Record<string, string>>({});
  const [, startTransition] = useTransition();
  const bundleBusy = useRef(false);
  const changeBundleQty = async (bundleId: string, quantity: number) => {
    if (bundleBusy.current) return; // one bundle mutation at a time
    bundleBusy.current = true;
    setPendingBundle(bundleId);
    setBundleErrors({});
    try {
      const r = await updateBundleCartQuantityAction(bundleId, quantity);
      if (r.ok) setBundles((prev) => prev.map((b) => (b.bundleId === bundleId ? { ...b, quantity: r.quantity } : b)));
      else {
        setBundleErrors({ [bundleId]: r.message });
        toast.error(r.message, { duration: TOAST_DURATION.error });
      }
    } catch {
      const message = "Could not update this bundle. Please try again.";
      setBundleErrors({ [bundleId]: message });
      toast.error(message, { duration: TOAST_DURATION.error });
    } finally {
      bundleBusy.current = false;
      setPendingBundle(null);
      startTransition(() => router.refresh());
    }
  };
  const removeBundle = async (bundleId: string) => {
    if (bundleBusy.current) return;
    bundleBusy.current = true;
    setPendingBundle(bundleId);
    setBundleErrors({});
    try {
      const r = await removeBundleCartItemAction(bundleId);
      if (r.removed) {
        const name = bundles.find((b) => b.bundleId === bundleId)?.name ?? "Bundle";
        setBundles((prev) => prev.filter((b) => b.bundleId !== bundleId));
        actionSuccess(cartToasts.remove.success(name), "removed");
      } else {
        const message = "Could not remove this bundle. Please try again.";
        setBundleErrors({ [bundleId]: message });
        toast.error(message, { duration: TOAST_DURATION.error });
      }
    } catch {
      const message = "Could not remove this bundle. Please try again.";
      setBundleErrors({ [bundleId]: message });
      toast.error(message, { duration: TOAST_DURATION.error });
    } finally {
      bundleBusy.current = false;
      setPendingBundle(null);
      startTransition(() => router.refresh());
    }
  };
  const hasAnyLine = cart.length > 0 || bundles.length > 0;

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

  return (
    <div className="relative min-h-svh overflow-hidden bg-muted pb-32 pt-28">
      <div className="pointer-events-none absolute -left-[10%] -top-[10%] h-1/2 w-1/2 rounded-full bg-secondary/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-[10%] top-[30%] h-[40%] w-[40%] rounded-full bg-secondary/10 blur-3xl" />

      {banner ?? <PageBanner image="/images/storefront/banner-fieldwork.webp" eyebrow="Secure checkout" title={<>Your <span className="text-white">Cart</span></>} intro="Review your products, adjust quantities and check out when you are ready." />}
      {above}
      <Container className="relative z-10">

        {/* Stale-item removal notice — ONE consolidated Alert, above the line items. */}
        {notice.length > 0 && (
          <div className="mb-6">
            <StaleItemsAlert names={notice} onDismiss={() => setNotice([])} />
          </div>
        )}

        {visiblePriceNotices.length > 0 && (
          <div className="mb-6">
            <PriceChangeNotice notices={visiblePriceNotices} onDismiss={dismissPriceNotice} />
          </div>
        )}

        {paymentsPaused && hasAnyLine && (
          <div className="mb-6">
            <PaymentsPausedNotice storeName={paymentsPaused.storeName} support={paymentsPaused.support} nearbyHelp={paymentsPaused.nearbyHelp} compact />
          </div>
        )}

        {/* Empty State vs Content */}
        <AnimatePresence mode="wait">
          {!hasAnyLine ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="rounded-3xl bg-card/70 border border-border backdrop-blur-xl shadow-sm"
            >
              <EmptyState
                icon={ShoppingCart}
                title="Your cart is empty"
                description="Browse products to get started"
                action={{ label: "Browse Products", href: "/products" }}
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
                  <h2 className="text-xl font-extrabold tracking-tight text-foreground">Your cart <span className="ml-1 text-sm font-semibold text-muted-foreground">{cart.length + bundles.length} {cart.length + bundles.length === 1 ? "product" : "products"} · {cart.reduce((n, i) => n + i.quantity, 0) + bundles.reduce((n, b) => n + b.quantity, 0)} {cart.reduce((n, i) => n + i.quantity, 0) + bundles.reduce((n, b) => n + b.quantity, 0) === 1 ? "unit" : "units"}</span></h2>
                </div>

                <div className="flex flex-col gap-4">
                  <AnimatePresence mode="popLayout">
                    {cart.map(item => (
                      <CartItemCard key={item.id} item={item} />
                    ))}
                  </AnimatePresence>
                </div>
                <BundleCartLines lines={bundles} pendingId={pendingBundle} errors={bundleErrors} onQuantity={changeBundleQty} onRemove={removeBundle} />

                <GroupOrderForm lines={cart.map((c) => ({ id: c.id, name: c.name }))} />

                {/* Recommendations */}
                <RecommendationStrip recommendations={recommendations} />
              </div>

              {/* Right Column: Timeline & Summary (Insights removed per request) */}
              <div className="lg:col-span-5 xl:col-span-4 flex flex-col">
                <div className="sticky top-24 flex flex-col gap-6">
                  {/* CartSummary is now the primary card */}
                  <CartSummary bundleTotal={bundleLinesTotal(bundles)} bundleCount={bundles.reduce((s, b) => s + b.quantity, 0)} bundleBlocked={bundleLinesBlockCheckout(bundles)} bundleCurrency={bundles[0]?.currency} paymentsPaused={!!paymentsPaused} minimumOrder={policies?.minimumOrderAmount ?? null} leadTime={policies?.deliveryLeadTime ?? null} />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </Container>
      {below}
    </div>
  );
}

export function CartView({
  items,
  currency,
  recommendations,
  removedProductNames,
  bundleLines = [],
  paymentsPaused = null,
  policies,
  priceNotices = [],
  banner,
  above,
  below,
}: {
  banner?: ReactNode;
  above?: ReactNode;
  below?: ReactNode;
  priceNotices?: PriceNotice[];
  items: CartItem[];
  currency: string;
  recommendations: CartRecommendation[];
  removedProductNames: string[];
  bundleLines?: CartBundleView[];
  paymentsPaused?: CartPaymentsPaused | null;
  policies?: CartPolicies;
}) {
  return (
    <CartProvider initialCart={items} currency={currency}>
      <CartContent priceNotices={priceNotices} recommendations={recommendations} removedProductNames={removedProductNames} bundleLines={bundleLines} paymentsPaused={paymentsPaused} policies={policies} banner={banner} above={above} below={below} />
    </CartProvider>
  );
}
