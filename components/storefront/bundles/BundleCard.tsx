import Link from "next/link";
import { Layers } from "lucide-react";
import type { StorefrontBundle } from "@/lib/bundles/server";
import { formatMoney } from "@/lib/storefront/money";
import { BundleVisual } from "./BundleVisual";
import { BundleAddButton } from "./BundleAddButton";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
// Staggered entrance, static strings so Tailwind keeps them.
const STAGGER = ["", "[animation-delay:70ms]", "[animation-delay:140ms]", "[animation-delay:210ms]", "[animation-delay:280ms]", "[animation-delay:350ms]"];

// List card: a stack of the bundle's own product photos, what is inside at a glance (no accordion to open), the saving spelled out, one clear button.
// The whole card is one link (stretched title link); the Add button sits above it.
export function BundleCard({ bundle, index = 0, animate = true }: { bundle: StorefrontBundle; index?: number; animate?: boolean }) {
  const saved = Math.max(0, Math.round((bundle.individualTotal - bundle.price) * 100) / 100);
  const units = bundle.constituents.reduce((n, c) => n + c.quantity, 0);
  const shown = bundle.constituents.slice(0, 3);
  const more = bundle.constituents.length - shown.length;
  return (
    <article
      className={`group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border/70 bg-card shadow-sm transition-[translate,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1.5 hover:shadow-[0_28px_50px_-24px_rgb(15_23_42/0.35)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${animate ? `animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none ${STAGGER[Math.min(index, STAGGER.length - 1)]}` : ""}`}
    >
      <div className="relative">
        <BundleVisual bundle={bundle} className="aspect-[16/10]" />
        {bundle.savingsPercent > 0 && (
          <span className="absolute left-3.5 top-3.5 z-20 inline-flex items-center gap-1.5 rounded-full bg-card/95 px-3 py-1 text-xs font-bold text-success-ink shadow-sm backdrop-blur">
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
            Save {bundle.savingsPercent}%
          </span>
        )}
        <span className="absolute right-3.5 top-3.5 z-20 inline-flex items-center gap-1.5 rounded-full bg-foreground/80 px-3 py-1 text-xs font-semibold text-background backdrop-blur">
          <Layers className="size-3.5" aria-hidden="true" />
          {bundle.constituents.length} products
        </span>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-lg font-extrabold leading-snug tracking-tight text-foreground">
          <Link href={`/bundles/${bundle.id}`} className={`rounded-sm after:absolute after:inset-0 after:content-[''] hover:text-primary-ink ${FOCUS}`}>
            {bundle.name}
          </Link>
        </h3>
        {bundle.description && <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{bundle.description}</p>}

        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Included: ${units} items`}>
          {shown.map((c) => (
            <li key={c.productId} className="max-w-full truncate rounded-full border border-border/70 bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground/80">
              <span className="font-bold text-primary-ink">{c.quantity}&times;</span> {c.name}
            </li>
          ))}
          {more > 0 && <li className="rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">+{more} more</li>}
        </ul>

        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div>
            {saved > 0 && <span className="block text-xs text-muted-foreground line-through">{formatMoney(bundle.individualTotal, bundle.currency)}</span>}
            <span className="block text-2xl font-black leading-none tracking-tight text-foreground">{formatMoney(bundle.price, bundle.currency)}</span>
            {saved > 0 && <span className="mt-1 block text-xs font-semibold text-success-ink">You save {formatMoney(saved, bundle.currency)}</span>}
          </div>
          <BundleAddButton bundleId={bundle.id} name={bundle.name} available={bundle.available} />
        </div>
      </div>
    </article>
  );
}
