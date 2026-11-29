import Link from "next/link";
import { ArrowLeft, Layers, Leaf, PackageCheck, ShieldCheck } from "lucide-react";
import type { StorefrontBundle } from "@/lib/bundles/server";
import { formatMoney } from "@/lib/storefront/money";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { productPath } from "@/lib/product-slug";
import { BundleVisual } from "./BundleVisual";
import { BundleAddButton } from "./BundleAddButton";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Bundle detail: the stacked photo visual and the products inside (each linked) on the left, the offer on the right (name, price, the saving spelled out, add to cart).
export function BundleDetail({ bundle }: { bundle: StorefrontBundle }) {
  const saved = Math.max(0, Math.round((bundle.individualTotal - bundle.price) * 100) / 100);
  const units = bundle.constituents.reduce((n, c) => n + c.quantity, 0);
  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-6">
        <Link href="/bundles" className={`group/back inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground transition-colors hover:text-foreground ${FOCUS}`}>
          <ArrowLeft className="size-4 transition-transform duration-300 group-hover/back:-translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
          All bundles
        </Link>
      </nav>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12">
        {/* Three grid items so a phone reads: picture, the offer (price + Add to cart), then what is inside; from lg the offer sits beside both. */}
        <div className="group relative overflow-hidden rounded-[2rem] border border-border/70 shadow-sm animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none lg:col-start-1 lg:row-start-1">
          <BundleVisual bundle={bundle} className="aspect-[4/3]" />
        </div>

        <div className="order-3 lg:order-none lg:col-start-1 lg:row-start-2">
          <section aria-labelledby="included-heading">
            <h2 id="included-heading" className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">What&rsquo;s included</h2>
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {bundle.constituents.map((c) => (
                <li key={c.productId}>
                  <Link href={productPath(c.productId, c.name)} className={`group/item flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-2.5 pr-3 transition-[translate,box-shadow,border-color] duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md motion-reduce:transition-none ${FOCUS}`}>
                    <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted/60">
                      {c.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote
                        <img src={deliveryImageUrl(c.image, 160) ?? c.image} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-500 group-hover/item:scale-110 motion-reduce:transition-none" />
                      ) : (
                        <Leaf className="size-5 text-muted-foreground/50" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">{c.name}</span>
                      <span className="block text-xs text-muted-foreground">{formatMoney(c.unitPrice, bundle.currency)} each</span>
                    </span>
                    <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary-ink">&times;{c.quantity}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="order-2 space-y-6 lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-28 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-delay:90ms] [animation-fill-mode:backwards] motion-reduce:animate-none">
          <header>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary-ink">
                <Layers className="size-3.5" aria-hidden="true" /> Bundle
              </span>
              {bundle.savingsPercent > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-3 py-1 text-xs font-bold text-success-ink">
                  <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                  Save {bundle.savingsPercent}%
                </span>
              )}
            </div>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-foreground sm:text-4xl">{bundle.name}</h1>
            {bundle.description && <p className="mt-3 text-base leading-relaxed text-muted-foreground">{bundle.description}</p>}
          </header>

          <div className="rounded-3xl border border-border/70 bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-4xl font-black tracking-tight text-foreground">{formatMoney(bundle.price, bundle.currency)}</span>
              {saved > 0 && <span className="text-base text-muted-foreground line-through">{formatMoney(bundle.individualTotal, bundle.currency)}</span>}
            </div>
            {saved > 0 && <p className="mt-1 text-sm font-semibold text-success-ink">You save {formatMoney(saved, bundle.currency)} compared with buying them separately</p>}
            <BundleAddButton bundleId={bundle.id} name={bundle.name} available={bundle.available} size="lg" className="mt-5 w-full" />
            <ul className="mt-5 space-y-2.5 border-t border-border/60 pt-5 text-sm text-muted-foreground">
              <li className="flex items-center gap-2.5"><PackageCheck className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />{bundle.constituents.length} products, {units} {units === 1 ? "item" : "items"} in total</li>
              <li className="flex items-center gap-2.5"><ShieldCheck className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />Added to your cart as one bundle at the bundle price</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
