"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Heart, Leaf, Loader2, RefreshCw, ShoppingCart } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import type { WishlistEntry, WishlistPage } from "@/lib/wishlist";
import { addToCartAction, listWishlistAction, toggleWishlistAction } from "@/app/(storefront)/products/actions";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { SafeImg } from "@/components/storefront/sections/SafeImg";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BTN = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-[transform,background-color,opacity] duration-200 active:scale-95 disabled:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-100 md:min-h-9 ${FOCUS}`;
// A tab left in the background refreshes itself at most this often when it comes back to the foreground.
const AUTO_REFRESH_MS = 20_000;

function formatPrice(price: string, currency: string): string {
  const n = Number(price);
  if (!price || !Number.isFinite(n)) return "";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

function Thumb({ e, size }: { e: WishlistEntry; size: string }) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted/50 ${size}`}>
      {e.image ? (
        <SafeImg src={deliveryImageUrl(e.image, 160) ?? e.image} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" fallback={<Leaf className="size-5 text-muted-foreground/40" aria-hidden="true" />} />
      ) : (
        <Leaf className="size-5 text-muted-foreground/40" aria-hidden="true" />
      )}
    </span>
  );
}

function Availability({ e }: { e: WishlistEntry }) {
  if (!e.available) return <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">No longer available</span>;
  if (e.stock <= 0) return <span className="inline-flex rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-ink">Out of stock</span>;
  return <span className="inline-flex rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink">In stock</span>;
}

export function WishlistGrid({ initial }: { initial: WishlistPage }) {
  const router = useRouter();
  const [items, setItems] = useState<WishlistEntry[]>(initial.items);
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor);
  const [busy, setBusy] = useState<{ id: string; kind: "add" | "remove" } | null>(null);
  const [pending, startTransition] = useTransition();
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number>(() => Date.now());
  // Ids fading out after a successful remove: the row eases away, then is dropped, so the list never snaps.
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const regionRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const lastLoad = useRef(0); // 0 until the mount effect stamps it (Date.now() is impure during render)
  const refreshingRef = useRef(false);

  // Pull the first page again (what a heart tapped anywhere else changed), keeping the current rows on screen until the answer arrives.
  const refresh = useCallback(async (manual: boolean) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const r = await listWishlistAction({ cursor: null });
      if (r.ok) {
        setItems(r.page.items);
        setCursor(r.page.nextCursor);
        lastLoad.current = Date.now();
        setUpdatedAt(Date.now());
        if (manual) toast.success("Wishlist is up to date", { duration: TOAST_DURATION.success });
      } else if (manual) toast.error(r.message, { duration: TOAST_DURATION.error });
    } catch {
      if (manual) toast.error("Couldn't refresh your wishlist. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    lastLoad.current = Date.now();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > AUTO_REFRESH_MS) void refresh(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);

  async function remove(e: WishlistEntry) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy({ id: e.id, kind: "remove" });
    const tid = toast.loading(`Removing ${e.name}...`);
    try {
      const r = await toggleWishlistAction({ productId: e.productId, desired: false });
      if (r.ok) {
        setLeaving((s) => new Set(s).add(e.id));
        window.setTimeout(() => {
          setItems((xs) => xs.filter((x) => x.id !== e.id));
          setLeaving((s) => {
            const n = new Set(s);
            n.delete(e.id);
            return n;
          });
        }, 280);
        // The removed row's button is gone: hand focus to the list region so keyboard users are not dropped to <body>.
        window.setTimeout(() => regionRef.current?.focus(), 300);
        toast.success(`${e.name} removed from your wishlist`, { id: tid, duration: TOAST_DURATION.success, icon: <Heart className="size-[22px]" strokeWidth={2.1} aria-hidden="true" /> });
      } else toast.error(r.message, { id: tid, duration: TOAST_DURATION.error });
    } catch {
      toast.error("Couldn't remove it. Please try again.", { id: tid, duration: TOAST_DURATION.error });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }
  async function add(e: WishlistEntry) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy({ id: e.id, kind: "add" });
    const tid = toast.loading(`Adding ${e.name} to your cart...`);
    try {
      const r = await addToCartAction(e.productId, 1);
      if (r.ok) {
        toast.success(`${e.name} added to your cart`, { id: tid, duration: TOAST_DURATION.success, icon: <ShoppingCart className="size-[22px]" strokeWidth={2.1} aria-hidden="true" /> });
        router.refresh();
      } else toast.error(r.message, { id: tid, duration: TOAST_DURATION.error });
    } catch {
      toast.error("Couldn't add to your cart. Please try again.", { id: tid, duration: TOAST_DURATION.error });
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
          setItems((xs) => [...xs, ...r.page.items.filter((n) => !xs.some((x) => x.id === n.id))]);
          setCursor(r.page.nextCursor);
        } else toast.error(r.message, { duration: TOAST_DURATION.error });
      } catch {
        toast.error("Couldn't load more. Please try again.", { duration: TOAST_DURATION.error });
      }
    });
  }

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {items.length === 0 ? "Nothing saved yet" : `${items.length}${cursor ? "+" : ""} saved ${items.length === 1 ? "item" : "items"}`}
        <span className="hidden sm:inline"> · updated {new Date(updatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
      </p>
      <button type="button" onClick={() => void refresh(true)} disabled={refreshing} aria-busy={refreshing} className={`${BTN} border text-foreground hover:bg-muted`}>
        <RefreshCw className={`size-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
        {refreshing ? "Refreshing..." : "Refresh"}
      </button>
    </div>
  );

  if (items.length === 0 && !cursor) {
    return (
      <div className="space-y-3">
        {toolbar}
        <div className={`rounded-lg border bg-card transition-opacity duration-200 ${refreshing ? "opacity-60" : "opacity-100"}`}>
          <EmptyState icon={Heart} title="Your wishlist is empty" description="Tap the heart on any product to save it here." action={{ label: "Browse products", href: "/products" }} />
        </div>
      </div>
    );
  }

  const rowState = (id: string) => (leaving.has(id) ? "pointer-events-none opacity-0" : "opacity-100");
  const rowBase = "transition-opacity duration-300 ease-out motion-reduce:transition-none";

  const actions = (e: WishlistEntry) => (
    <div className="flex flex-wrap items-center gap-2">
      {e.available && (
        <button type="button" onClick={() => add(e)} disabled={busy !== null || e.stock <= 0} aria-busy={busy?.id === e.id && busy.kind === "add"} aria-label={`Add ${e.name} to cart`} className={`${BTN} bg-primary text-primary-foreground hover:bg-primary/90`}>
          {busy?.id === e.id && busy.kind === "add" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShoppingCart className="size-4" aria-hidden="true" />}
          {busy?.id === e.id && busy.kind === "add" ? "Adding..." : e.stock <= 0 ? "Out of stock" : "Add to cart"}
        </button>
      )}
      <button type="button" onClick={() => remove(e)} disabled={busy !== null} aria-busy={busy?.id === e.id && busy.kind === "remove"} aria-label={`Remove ${e.name} from wishlist`} className={`${BTN} border text-foreground hover:bg-muted`}>
        {busy?.id === e.id && busy.kind === "remove" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
        {busy?.id === e.id && busy.kind === "remove" ? "Removing..." : "Remove"}
      </button>
    </div>
  );

  const nameOf = (e: WishlistEntry) =>
    e.available ? (
      <Link href={`/products/${e.productId}`} className={`rounded-sm font-semibold hover:text-primary-ink ${FOCUS}`}>
        {e.name}
      </Link>
    ) : (
      <span className="font-semibold">{e.name}</span>
    );

  return (
    <div ref={regionRef} tabIndex={-1} className="space-y-3 outline-none">
      {toolbar}
      <div className={`transition-opacity duration-200 motion-reduce:transition-none ${refreshing ? "opacity-70" : "opacity-100"}`} aria-busy={refreshing}>
        {/* md and up: a table */}
        <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
          <table className="w-full text-sm" aria-label="Saved products">
            <thead className="bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">Product</th>
                <th scope="col" className="px-4 py-3">Category</th>
                <th scope="col" className="px-4 py-3 text-right">Price</th>
                <th scope="col" className="px-4 py-3">Availability</th>
                <th scope="col" className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((e) => (
                <tr key={e.id} className={`${rowBase} ${rowState(e.id)} animate-in fade-in-0 duration-300 motion-reduce:animate-none hover:bg-muted/30`}>
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Thumb e={e} size="size-12" />
                      <span className="line-clamp-2 break-words">{nameOf(e)}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{e.categoryName}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatPrice(e.price, e.currency)}</td>
                  <td className="px-4 py-3"><Availability e={e} /></td>
                  <td className="px-4 py-3">{actions(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* below md: cards */}
        <ul aria-label="Saved products" className="space-y-3 md:hidden">
          {items.map((e) => (
            <li key={e.id} className={`${rowBase} ${rowState(e.id)} animate-in fade-in-0 slide-in-from-bottom-2 rounded-lg border bg-card p-4 duration-300 [animation-fill-mode:backwards] motion-reduce:animate-none`}>
              <div className="flex items-start gap-3">
                <Thumb e={e} size="size-16" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words">{nameOf(e)}</p>
                  <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{e.categoryName}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {formatPrice(e.price, e.currency) && <span className="font-mono text-sm font-medium tabular-nums">{formatPrice(e.price, e.currency)}</span>}
                    <Availability e={e} />
                  </div>
                </div>
              </div>
              <div className="mt-3">{actions(e)}</div>
            </li>
          ))}
        </ul>
      </div>
      {cursor && (
        <button type="button" onClick={more} disabled={pending} aria-busy={pending} className={`${BTN} border text-foreground hover:bg-muted`}>
          {pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {pending ? "Loading..." : "Load more"}
        </button>
      )}
    </div>
  );
}
