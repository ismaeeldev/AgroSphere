"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Check, ChevronDown, Leaf, ShoppingCart } from "lucide-react";
import type { StorefrontBundle } from "@/lib/bundles/server";
import { formatMoney } from "@/context/CartContext";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function BundleCard({ bundle, detail = false }: { bundle: StorefrontBundle; detail?: boolean }) {
  const [open, setOpen] = useState(detail);
  const Heading = detail ? "h1" : "h3"; // the detail page has no other h1
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const out = !bundle.available;
  const router = useRouter();
  const inFlight = useRef(false);
  async function add() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const res = await fetch("/api/storefront/bundles/cart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bundleId: bundle.id, quantity: 1 }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success("Added to cart");
        router.refresh(); // sync the server-rendered cart badge/totals
      } else toast.error(d.message ?? "Could not add this bundle.");
    } catch {
      toast.error("Network error - the bundle was not added. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <article className="group relative rounded-2xl overflow-hidden h-full border border-border/80 bg-card flex flex-col shadow-xs hover:shadow-xl hover:shadow-primary/5 transition-all duration-300">
      <div className="relative h-48 flex-shrink-0 overflow-hidden bg-muted/40">
        {bundle.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote
          <img src={deliveryImageUrl(bundle.image, 360) ?? bundle.image} alt={bundle.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-[900ms] ease-out group-hover:scale-110" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary-mid via-primary to-primary-glass">
            <Leaf className="h-20 w-20 text-white/25" aria-hidden="true" />
          </div>
        )}
        <span className="absolute top-3 left-3 z-10 bg-primary text-primary-foreground text-[11px] px-2.5 py-0.5 rounded-full shadow-sm font-bold tracking-wider uppercase pointer-events-none">Bundle</span>
        {bundle.savingsPercent > 0 && <span className="absolute right-4 top-4 rounded-full bg-secondary px-3 py-1 text-xs font-extrabold text-secondary-foreground shadow-md">Save {bundle.savingsPercent}%</span>}
              </div>

      <div className="flex flex-1 flex-col p-6">
        <Heading className="mb-2 text-xl font-extrabold tracking-tight text-foreground">
          {detail ? bundle.name : <Link href={`/bundles/${bundle.id}`} className={`inline-flex items-center gap-1 transition-colors hover:text-primary-ink ${FOCUS}`}>{bundle.name}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link>}
        </Heading>

        <button type="button" aria-expanded={open} aria-controls={`${listId}`} onClick={() => setOpen((o) => !o)} className={`mb-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-full text-sm font-semibold text-primary-ink ${FOCUS}`}>
          What&rsquo;s included
          <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {/* grid-template-rows 0fr -> 1fr: the list opens without a layout jump; inert while closed keeps it out of the tab order */}
        <div id={listId} className={`grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
          <ul className="min-h-0 space-y-2 overflow-hidden text-sm text-muted-foreground">
            {bundle.constituents.map((c) => (
              <li key={c.productId} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
                <span>{c.quantity} &times; {c.name}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mb-4" />

        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-4">
          <span>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Bundle price</span>
            <span className="text-2xl font-black tracking-tight text-foreground">{formatMoney(bundle.price, bundle.currency)}</span>
          </span>
          {out ? (
            <span className="inline-flex h-11 items-center px-4 rounded-full bg-muted text-muted-foreground text-xs font-medium">Out of stock</span>
          ) : (
          <button type="button" disabled={busy} onClick={add} className={`btn-shimmer inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-md transition-all duration-300 hover:scale-[1.04] active:scale-[0.97] disabled:opacity-50 disabled:hover:scale-100 ${FOCUS}`}>
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            {busy ? "Adding..." : "Add to cart"}
          </button>
          )}
        </div>
      </div>
    </article>
  );
}
