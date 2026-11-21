"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Heart, Leaf, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { toast } from "sonner";
import { TOAST_DURATION } from "@/lib/toasts";
import type { WishlistEntry, WishlistPage } from "@/lib/wishlist";
import { addToCartAction, listWishlistAction, toggleWishlistAction } from "@/app/(storefront)/products/actions";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BTN = `inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold disabled:opacity-60 ${FOCUS}`;

function formatPrice(price: string, currency: string): string {
  const n = Number(price);
  if (!price || !Number.isFinite(n)) return "";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

export function WishlistGrid({ initial }: { initial: WishlistPage }) {
  const router = useRouter();
  const [items, setItems] = useState<WishlistEntry[]>(initial.items);
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const regionRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  async function remove(e: WishlistEntry) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(e.id);
    try {
      const r = await toggleWishlistAction({ productId: e.productId, desired: false });
      if (r.ok) {
        setItems((xs) => xs.filter((x) => x.id !== e.id));
        // The removed row's button is gone: hand focus to the list region so keyboard users are not dropped to <body>.
        requestAnimationFrame(() => regionRef.current?.focus());
        toast.info(`${e.name} removed from your wishlist`, { duration: TOAST_DURATION.info });
      } else toast.error(r.message, { duration: TOAST_DURATION.error });
    } catch {
      toast.error("Couldn't remove it - try again.", { duration: TOAST_DURATION.error });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }
  async function add(e: WishlistEntry) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(e.id);
    try {
      const r = await addToCartAction(e.productId, 1);
      if (r.ok) {
        toast.success("Added to cart", { duration: TOAST_DURATION.success });
        router.refresh();
      } else toast.error(r.message, { duration: TOAST_DURATION.error });
    } catch {
      toast.error("Couldn't add to cart - try again.", { duration: TOAST_DURATION.error });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }
  function more() {
    startTransition(async () => {
      try {
        const r = await listWishlistAction({ cursor });
        if (r.ok) {
          setItems((xs) => [...xs, ...r.page.items]);
          setCursor(r.page.nextCursor);
        } else toast.error(r.message, { duration: TOAST_DURATION.error });
      } catch {
        toast.error("Couldn't load more - try again.", { duration: TOAST_DURATION.error });
      }
    });
  }

  if (items.length === 0 && !cursor) {
    return (
      <div className="rounded-lg border bg-card">
        <EmptyState icon={Heart} title="Your wishlist is empty" description="Items you save will appear here." />
      </div>
    );
  }

  return (
    <div ref={regionRef} tabIndex={-1} className="space-y-4 outline-none">
      <ul aria-label="Saved products" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((e) => (
          <li key={e.id} className="flex flex-col overflow-hidden rounded-xl border bg-card">
            <div className="relative h-40 bg-muted/40">
              {e.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- remote tenant image (same as ProductCard)
                <img src={deliveryImageUrl(e.image, 360) ?? e.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <Leaf className="absolute inset-0 m-auto size-12 text-muted-foreground/30" aria-hidden="true" />
              )}
            </div>
            <div className="flex flex-1 flex-col gap-2 p-4">
              <h3 className="line-clamp-2 break-words font-heading text-base font-semibold text-foreground">
                {e.available ? (
                  <Link href={`/products/${e.productId}`} className={`rounded-sm hover:text-primary-ink ${FOCUS}`}>
                    {e.name}
                  </Link>
                ) : (
                  e.name
                )}
              </h3>
              <p className="line-clamp-1 break-words text-sm text-muted-foreground">{e.categoryName}</p>
              {formatPrice(e.price, e.currency) && <p className="font-mono text-sm font-medium tabular-nums text-foreground">{formatPrice(e.price, e.currency)}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                {e.available ? (
                  <button type="button" onClick={() => add(e)} disabled={busy === e.id || e.stock <= 0} className={`${BTN} bg-primary text-primary-foreground`}>
                    {busy === e.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                    {busy === e.id ? <span className="sr-only">Working</span> : null}
                    {e.stock <= 0 ? "Out of stock" : "Add to Cart"}
                  </button>
                ) : (
                  <span className="inline-flex min-h-8 items-center rounded-full bg-muted px-3 text-xs font-semibold text-muted-foreground">No longer available</span>
                )}
                <button type="button" onClick={() => remove(e)} disabled={busy === e.id} aria-busy={busy === e.id} aria-label={`Remove ${e.name} from wishlist`} className={`${BTN} border text-foreground`}>
                  Remove
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {cursor && (
        <button type="button" onClick={more} disabled={pending} aria-busy={pending} className={`${BTN} border text-foreground`}>
          {pending ? "Loading…" : "Load more"}
        </button>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {items.length} saved {items.length === 1 ? "item" : "items"}
      </p>
    </div>
  );
}
