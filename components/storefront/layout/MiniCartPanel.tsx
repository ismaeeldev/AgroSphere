"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShoppingBag, Trash2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { getMiniCartAction, type MiniCartLine, type MiniCartSnapshot } from "@/app/(storefront)/chrome-actions";
import { takeWarmCart } from "./mini-cart-warm";
import { removeBundleCartItemAction, removeCartItemAction } from "@/app/(storefront)/cart/actions";
import { cn } from "@/lib/utils";

// SF-C mini-cart drawer. The trigger is a real button (the badge count is server-rendered); the panel is an overlay (Base UI Dialog: focus trap,
// Escape, focus returns to the trigger, body scroll lock - the storefront html has scrollbar-gutter: stable so the page never jumps). Lines are
// loaded when it opens and re-loaded when the server cart count changes while open. Row height is fixed (skeleton = real row) so loading and
// removing never resize the panel's footer. "View cart" and "Checkout" are plain links; nothing here can start a payment.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function MiniCartPanel({ cartCount, onClose }: { cartCount: number; onClose: () => void }) {
  const router = useRouter();
  const open = true;
  const setOpen = (o: boolean) => { if (!o) onClose(); };
  const [snap, setSnap] = useState<MiniCartSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Fetch on open, again whenever the server-rendered count changes while open (add/remove elsewhere), and on "Try again".
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (tick === 0 ? (takeWarmCart() ?? getMiniCartAction()) : getMiniCartAction()).then(
      (s) => {
        if (cancelled) return;
        setSnap(s);
        setFailed(!s.ok);
      },
      () => {
        if (!cancelled) setFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [open, cartCount, tick]);

  async function remove(line: MiniCartLine) {
    const productId = line.productId;
    setBusyId(productId);
    try {
      // F-2122: a bundle line is removed through the bundle action (its productId is the bundle id).
      const { removed } = line.kind === "bundle" ? await removeBundleCartItemAction(productId) : await removeCartItemAction(productId);
      if (removed) {
        setSnap((s) => (s && s.ok ? { ...s, lines: s.lines.filter((l) => l.productId !== productId) } : s));
        router.refresh(); // server-rendered badge + subtotal
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusyId(null);
    }
  }

  const lines = snap && snap.ok ? snap.lines : [];
  const loading = !snap && !failed;
  return (
    <Sheet open onOpenChange={setOpen}>
      <SheetContent side="right" className="gap-0 p-0 sm:max-w-md" aria-label="Your cart">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle className="text-lg">Your cart</SheetTitle>
          <SheetDescription>{snap && snap.ok ? `${snap.count} item${snap.count === 1 ? "" : "s"}` : "Loading your items"}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3" aria-busy={loading}>
          {loading && (
            <ul aria-hidden="true" className="space-y-3">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex h-20 items-center gap-3">
                  <span className="sf-img-ph size-16 shrink-0 rounded-xl" />
                  <span className="sf-img-ph h-10 flex-1 rounded-lg" />
                </li>
              ))}
            </ul>
          )}
          {failed && (
            <p role="alert" className="py-6 text-sm text-destructive">
              We could not load your cart.{" "}
              <button type="button" onClick={() => { setFailed(false); setTick((n) => n + 1); }} className={cn("min-h-11 font-semibold underline underline-offset-4", FOCUS_RING)}>
                Try again
              </button>
            </p>
          )}
          {!loading && !failed && lines.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <ShoppingBag className="size-10 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">Your cart is empty.</p>
              <Link href="/products" onClick={() => setOpen(false)} className={cn("inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground", FOCUS_RING)}>
                Browse products
              </Link>
            </div>
          )}
          {lines.length > 0 && (
            <ul className="divide-y">
              {lines.map((l) => (
                <li key={l.productId} className="flex h-20 items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote */}
                  <img src={l.image} alt="" width={64} height={64} className="size-16 shrink-0 rounded-xl bg-muted object-cover" />
                  <div className="min-w-0 flex-1">
                    <Link href={l.kind === "bundle" ? "/cart" : `/products/${l.productId}`} onClick={() => setOpen(false)} className={cn("block truncate rounded-sm text-sm font-semibold", FOCUS_RING)}>
                      {l.name}
                    </Link>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {l.quantity} x {l.priceLabel}
                    </p>
                  </div>
                  <button type="button" onClick={() => void remove(l)} disabled={busyId === l.productId} aria-label={`Remove ${l.name}`} className={cn("flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-destructive disabled:opacity-50", FOCUS_RING)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-3 border-t px-5 py-4">
          <p className="flex items-baseline justify-between text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="min-w-[6ch] text-right text-base font-bold tabular-nums">{snap && snap.ok ? snap.subtotalLabel : " "}</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Link href="/cart" onClick={() => setOpen(false)} className={cn("inline-flex min-h-11 items-center justify-center rounded-full border text-sm font-semibold hover:bg-muted", FOCUS_RING)}>
              View cart
            </Link>
            <Link href="/checkout" onClick={() => setOpen(false)} aria-disabled={lines.length === 0} className={cn("inline-flex min-h-11 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground", lines.length === 0 && "pointer-events-none opacity-50", FOCUS_RING)}>
              Checkout
            </Link>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
