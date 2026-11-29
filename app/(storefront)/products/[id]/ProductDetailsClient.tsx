"use client";

import Link from "next/link";
import { useState } from "react";
import { Container } from "@/components/shared/Container";
import { ArrowRight, Calculator, ExternalLink, FileText, Headset, Minus, Plus, ShieldAlert, ShieldCheck, Star, Store } from "lucide-react";
import { Collapsible } from "@/components/storefront/catalog/Collapsible";
import type { CatalogProduct, StorefrontProductDetail } from "@/lib/storefront/catalog";
import { AddToCartButton } from "@/components/storefront/catalog/AddToCartButton";
import { BackInStockButton } from "@/components/storefront/catalog/BackInStockButton";
import { WishlistButton } from "@/components/storefront/catalog/WishlistButton";
import { VolumePriceStepper } from "@/components/storefront/catalog/VolumePriceStepper";
import { VolumePricingTable, type VolumeTierRow } from "@/components/storefront/catalog/VolumePricingTable";
import { ProductCard } from "@/components/storefront/catalog/ProductCard";
import { ProductGallery } from "@/components/storefront/catalog/ProductGallery";
import { Breadcrumbs, RecentlyViewed, ShareAndPrint } from "@/components/storefront/catalog/ProductExtras";

// Module 7.3 (SRS 4.3.2) + SF1 premium pass - product detail presentation. Receives everything as props from the
// Server Component (app/(storefront)/products/[id]/page.tsx); it fetches NOTHING itself.
//  - Restricted-use products keep the approved-label callout directly under the description, at full weight
//    (SRS 4.3.2 / 5.14: never collapsed or tabbed away).
//  - Safety, handling and dose guidance live in accordions (native <details>: keyboard + no-JS accessible, and
//    all panels open when printed so the "Print safety sheet" output is complete).
//  - No fabricated reviews, ratings or delivery promises: only data the tenant actually has is shown.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function QuantityStepper({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  const btn = `flex size-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted disabled:opacity-40 ${FOCUS_RING}`;
  return (
    <div className="inline-flex items-center rounded-full border border-border bg-card" role="group" aria-label="Quantity">
      <button type="button" aria-label="Decrease quantity" disabled={value <= 1} onClick={() => onChange(Math.max(1, value - 1))} className={btn}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <span className="min-w-10 text-center text-base font-semibold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label="Increase quantity" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={btn}>
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function ProductDetailsClient({
  product,
  related,
  backInStockEnabled,
  isCustomer,
  accountEmail,
  initialSaved = false,
  relatedSavedIds = [],
  initialWatching = false,
  volumeTiers = [],
  kits = [],
  basePrice = 0,
  currency = "USD",
  doseHref = null,
  reviewCount = 0,
  deliveryNote = null,
  returnNote = null,
  minimumOrder = null,
  children,
}: {
  /** Server-rendered sections (registration details, safety intervals, reviews) shown right after "Product information", before the related products. */
  children?: React.ReactNode;
  product: StorefrontProductDetail;
  related: CatalogProduct[];
  backInStockEnabled: boolean;
  isCustomer: boolean;
  accountEmail?: string;
  initialSaved?: boolean;
  relatedSavedIds?: string[];
  initialWatching?: boolean;
  volumeTiers?: VolumeTierRow[];
  kits?: { id: string; name: string }[];
  basePrice?: number;
  currency?: string;
  /** /precision-dose?product=<id> when the store's calculator is enabled AND this product is configured for it. */
  doseHref?: string | null;
  reviewCount?: number;
  /** SF2: the store's delivery lead time and minimum order (Dashboard > Settings). */
  deliveryNote?: string | null;
  /** F-1080: one line about the store's return window (null = the store takes no online return requests). */
  returnNote?: string | null;
  minimumOrder?: number | null;
}) {
  const [qty, setQty] = useState(1);
  const outOfStock = product.stock <= 0;
  const isRestricted = product.regulatoryClass === "restricted_use";
  const purchasable = product.purchasable;
  const canBuy = !outOfStock && purchasable;
  const maxQty = Math.max(1, Math.min(product.stock, 999));
  const hasTiers = volumeTiers.length > 0;

  return (
    <div className={`min-h-svh bg-background ${canBuy ? "pb-24 md:pb-0" : ""}`}>
      <section className="pb-12 pt-28 sm:pb-16">
        <Container>
          <Breadcrumbs category={product.categoryName} categoryId={product.categoryId} name={product.name} />

          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-14">
            {/* Gallery (sticky on desktop so the buy box and the photos stay in view together) */}
            <div className="mx-auto w-full max-w-xl lg:sticky lg:top-28 lg:max-w-none">
              <ProductGallery images={product.images} name={product.name} />
            </div>

            {/* Buy box */}
            <div className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Link href={`/products?category=${encodeURIComponent(product.categoryId)}`} className={`inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-xs font-bold uppercase tracking-wider text-primary-ink hover:bg-muted ${FOCUS_RING}`}>
                  {product.categoryName}
                </Link>
                {isRestricted && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-warning-ink">
                    <ShieldAlert className="size-4" aria-hidden="true" />
                    Restricted use
                  </span>
                )}
              </div>

              <div className="flex items-start justify-between gap-4">
                <h1 className="break-words text-3xl font-extrabold leading-tight tracking-tight text-foreground sm:text-4xl lg:text-5xl">{product.name}</h1>
                <WishlistButton productId={product.id} productName={product.name} initialSaved={initialSaved} className="mt-1 shrink-0" />
              </div>

              {product.rating && (
                <a href="#reviews-heading" className={`mt-3 inline-flex min-h-11 items-center gap-2 rounded-md ${FOCUS_RING}`}>
                  <Star fill="currentColor" className="size-5 text-accent" aria-hidden="true" />
                  <span className="text-base font-bold text-foreground">{product.rating}</span>
                  <span className="text-sm text-muted-foreground underline underline-offset-4">{reviewCount > 0 ? `${reviewCount} review${reviewCount === 1 ? "" : "s"}` : "Rating"}</span>
                </a>
              )}

              <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-2">
                <span className="text-4xl font-extrabold tabular-nums text-foreground sm:text-5xl" data-testid="pdp-price">{product.priceLabel}</span>
                {hasTiers && <span className="pb-1 text-sm font-medium text-primary-ink">Buy more, pay less per unit</span>}
              </div>

              {/* F-1078: say what the price does not include, before the buyer adds to cart. */}
              <p className="mt-1 text-xs text-muted-foreground" data-testid="pdp-price-note">Price excludes tax and delivery. Tax is calculated at payment; delivery is arranged and charged separately by the store.</p>

              {/* Stock state */}
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold" data-testid="pdp-stock">
                <span aria-hidden="true" className={`size-2.5 rounded-full ${outOfStock ? "bg-destructive" : product.lowStock ? "bg-warning" : "bg-success"}`} />
                <span className={outOfStock ? "text-muted-foreground" : product.lowStock ? "text-warning-ink" : "text-foreground"}>
                  {outOfStock ? "Out of stock" : product.lowStock ? `Only ${product.stock} left` : "In stock"}
                </span>
              </p>

              <p className="mt-5 whitespace-pre-line text-lg leading-relaxed text-muted-foreground">{product.description}</p>

              {/* RESTRICTED-USE LABEL (SRS 4.3.2 / 5.14) */}
              {isRestricted && (
                <div className="mt-6 rounded-2xl border-2 border-warning/40 bg-warning/10 p-5">
                  <p className="flex items-center gap-2 text-lg font-bold text-warning-ink">
                    <ShieldAlert className="size-5 shrink-0" aria-hidden="true" />
                    Restricted-use product
                  </p>
                  <p className="mt-1 text-base text-warning-ink/80">Read the approved label for dosage, safety and handling instructions before you buy or apply this product.</p>
                  {product.approvedLabelUrl ? (
                    <a href={product.approvedLabelUrl} target="_blank" rel="noopener noreferrer" className={`mt-4 inline-flex h-12 items-center gap-2 rounded-full bg-warning-ink px-5 text-base font-bold text-card transition-colors hover:bg-warning-ink/90 ${FOCUS_RING}`}>
                      <FileText className="size-5" aria-hidden="true" />
                      View Approved Label Document
                      <ExternalLink className="size-4" aria-hidden="true" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : (
                    <p className="mt-3 text-base font-semibold text-warning-ink">The approved label document is temporarily unavailable - please contact the store before purchasing.</p>
                  )}
                </div>
              )}

              {/* Regulatory / documents (real tenant data only): applicator licence requirement and the uploaded product label */}
              {product.requiresApplicatorCredential && (
                <p data-testid="pdp-credential-notice" className="mt-4 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm font-medium text-warning-ink">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>Sold to licensed applicators only. You will be asked for your applicator credential reference at checkout.</span>
                </p>
              )}
              {!isRestricted && product.approvedLabelUrl && (
                <div data-testid="pdp-documents" className="mt-4 print:hidden">
                  <h2 className="sr-only">Product documents</h2>
                  <a href={product.approvedLabelUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted ${FOCUS_RING}`}>
                    <FileText className="size-4" aria-hidden="true" />
                    Product label and safety document
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </div>
              )}

              {/* Volume pricing + quantity + CTA */}
              <div className="mt-6 space-y-4">
                {hasTiers && canBuy && (
                  <VolumePriceStepper productId={product.id} basePrice={basePrice} currency={currency} tiers={volumeTiers} stock={product.stock} quantity={qty} onQuantityChange={setQty} />
                )}
                {hasTiers && <VolumePricingTable basePrice={basePrice} basePriceLabel={product.priceLabel} tiers={volumeTiers} stock={product.stock} />}
                {canBuy && !hasTiers && (
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-muted-foreground">Quantity</span>
                    <QuantityStepper value={qty} max={maxQty} onChange={setQty} />
                  </div>
                )}
                {outOfStock ? (
                  backInStockEnabled ? <BackInStockButton productId={product.id} enabled={backInStockEnabled} isCustomer={isCustomer} accountEmail={accountEmail} initialWatching={initialWatching} /> : null
                ) : purchasable ? (
                  <AddToCartButton productId={product.id} quantity={qty} variant="hero" showViewCart className="hidden w-full md:flex" />
                ) : null}
              </div>

              {(deliveryNote || minimumOrder || returnNote) && (
                <ul data-testid="store-delivery-notes" className="mt-4 space-y-1 text-sm text-muted-foreground">
                  {deliveryNote && (
                    <li>
                      <span className="font-semibold text-foreground">Delivery:</span> {deliveryNote}
                    </li>
                  )}
                  {returnNote ? <li data-testid="return-window-note">{returnNote}</li> : null}
                  {minimumOrder ? (
                    <li>
                      <span className="font-semibold text-foreground">Minimum order:</span> {new Intl.NumberFormat("en-US", { style: "currency", currency: (product as { currency?: string }).currency ?? currency }).format(minimumOrder)}
                    </li>
                  ) : null}
                </ul>
              )}

              {/* Dose calculator deep link: a real call-to-action, right under the buy button */}
              {doseHref && (
                <Link href={doseHref} className={`group mt-4 flex min-h-14 items-center gap-4 rounded-2xl border border-primary/25 bg-primary/5 p-4 transition-colors hover:bg-primary/10 print:hidden ${FOCUS_RING}`}>
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Calculator className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-foreground">Calculate my dose</span>
                    <span className="block text-sm text-muted-foreground">Enter your field size and get the amount of {product.name} you need.</span>
                  </span>
                  <ArrowRight className="size-5 shrink-0 text-primary-ink transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              )}

              {kits.length > 0 && (
                <p data-testid="also-in-kit" className="mt-5 rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm text-foreground">
                  Also in this kit:{" "}
                  {kits.map((k, i) => (
                    <span key={k.id}>
                      {i > 0 && ", "}
                      <Link href={"/bundles/" + k.id} className={`font-medium underline underline-offset-4 ${FOCUS_RING}`}>{k.name}</Link>
                    </span>
                  ))}
                </p>
              )}

              {/* Trust row: only statements that are true for every tenant product */}
              <ul className="mt-6 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card" aria-label="Why buy here">
                {[
                  { icon: Store, title: "Sold by this store", desc: "Supplied and supported directly by the store." },
                  { icon: ShieldCheck, title: "Label and safety info", desc: "Read the guidance below before you apply." },
                  { icon: Headset, title: "Ask before you buy", desc: "Questions? Ask the store assistant." },
                ].map((t) => (
                  <li key={t.title} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
                      <t.icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold leading-tight text-foreground">{t.title}</span>
                      <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{t.desc}</span>
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-6 flex flex-wrap items-center gap-2 print:hidden">
                <Link href="/chatbot" className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted ${FOCUS_RING}`}>
                  <Headset className="size-4" aria-hidden="true" />
                  Ask about this product
                </Link>
              </div>
              <div className="mt-3">
                <ShareAndPrint name={product.name} />
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Details accordions: description, safe use, handling. Open when printed. */}
      <section className="border-t border-border bg-card py-12" aria-labelledby="details-heading">
        <Container>
          <div className="mx-auto max-w-3xl">
            <h2 id="details-heading" className="mb-2 text-2xl font-bold text-foreground">Product information</h2>
            <div className="border-t border-border">
              <Collapsible title={`About ${product.name}`} defaultOpen>
                <p className="whitespace-pre-line">{product.description}</p>
                <dl data-testid="pdp-specs" className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border border-border bg-background p-4 text-sm">
                  <dt className="text-muted-foreground">Category</dt>
                  <dd className="font-medium text-foreground">{product.categoryName}</dd>
                  {product.sku && (<><dt className="text-muted-foreground">SKU</dt><dd className="font-mono text-foreground">{product.sku}</dd></>)}
                  <dt className="text-muted-foreground">Regulatory class</dt>
                  <dd className="font-medium text-foreground">{isRestricted ? "Restricted use" : "General use"}{product.requiresApplicatorCredential ? ", applicator credential required" : ""}</dd>
                  <dt className="text-muted-foreground">Availability</dt>
                  <dd className="font-medium text-foreground">{outOfStock ? "Out of stock" : product.lowStock ? `Only ${product.stock} left` : "In stock"}</dd>
                </dl>
              </Collapsible>
              <Collapsible title="Using it safely">
                <ol className="list-decimal space-y-2 pl-5">
                  <li>Read the label first: crop, dose, timing and safety notes are printed on the pack.</li>
                  <li>Wear gloves, long sleeves, and eye and face protection as the label directs.</li>
                  <li>Measure the dose for your field area{doseHref ? " with the Precision Dose calculator" : ""}.</li>
                  <li>Apply in calm, dry weather, keep spray away from water sources, and store the product safely afterwards.</li>
                </ol>
                <p className="mt-3 text-sm">These are general good-practice steps. The product label always comes first.</p>
              </Collapsible>
              <Collapsible title="Storage and handling">
                <p>Keep the product in its original, closed container, out of reach of children and animals, away from food and feed, and out of direct sun and heat. Never reuse empty containers.</p>
              </Collapsible>
            </div>
          </div>
        </Container>
      </section>

      {children}

      {related.length > 0 && (
        <section className="bg-muted py-14" aria-labelledby="related-heading">
          <Container>
            <h2 id="related-heading" className="mb-8 text-2xl font-bold text-foreground sm:text-3xl">
              More in {product.categoryName}
            </h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} initialSaved={relatedSavedIds.includes(p.id)} />
              ))}
            </div>
          </Container>
        </section>
      )}

      <RecentlyViewed currentId={product.id} currentName={product.name} />

      {/* Sticky mobile bar: price + add to cart */}
      {canBuy && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:hidden print:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3 pr-[4.25rem]">
            <div className="min-w-0 shrink-0">
              <p className="text-xs text-muted-foreground">Price</p>
              <p className="text-lg font-extrabold tabular-nums text-foreground">{product.priceLabel}</p>
            </div>
            <AddToCartButton productId={product.id} quantity={qty} variant="hero" className="h-12 min-w-0 flex-1 px-4 text-base" />
          </div>
        </div>
      )}
    </div>
  );
}
