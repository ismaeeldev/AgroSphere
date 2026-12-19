import { pricePerBaseUnit } from "@/lib/pack-unit-price";
import { safetyFactsFrom } from "@/lib/dosage/safety-facts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import { getWishlistedIds } from "@/lib/wishlist";
import { isWatching } from "@/lib/stock-watch/stock-watch";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getRelatedProducts, getStorefrontProduct } from "@/lib/storefront/catalog";
import { requirePlan } from "@/lib/guards/require-plan";
import { withTenantContext } from "@/lib/auth-db";
import { listAvailableKitsForProduct } from "@/lib/bundles/server";
import { socialImageUrl } from "@/lib/storefront/image-delivery";
import { formatPrice } from "@/lib/storefront/home-catalog";
import { parsePriceBreaks, toCents } from "@/lib/pricing/volume-pricing";
import { canReview, listPublicReviews } from "@/lib/reviews/storefront";
import { getDisabledPageKeys } from "@/lib/storefront/page-config";
import { ProductReviews } from "@/components/storefront/reviews/ProductReviews";
import ProductDetailsClient from "./ProductDetailsClient";
import { getStorePolicies } from "@/lib/store-policies/server";
import { returnWindowSummary } from "@/lib/store-policies/shared";
import { safeSlice } from "@/lib/safe-slice";
import { headers } from "next/headers";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { productIdFromSegment, productPath } from "@/lib/product-slug";
import { buildProductJsonLd, ldScriptJson } from "@/lib/seo/product-jsonld";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { BlockSlot } from "@/components/storefront/edit/BlockSlot";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// Module 7.3 (SRS 4.3.2) — server-rendered product detail. All data is fetched HERE, in the Server
// Component (no client-side useEffect fetch): the product (visible products of THIS tenant only —
// inactive/archived/foreign/nonexistent ids all 404 via notFound(), never a partial render), its
// related products (ONE query — lib/storefront/catalog.ts getRelatedProducts), and the Standard+
// plan check for the back-in-stock opt-in.

interface Props {
  params: Promise<{ id: string }>;
}

async function loadProduct(params: Props["params"]) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { id } = await params;
  const productId = productIdFromSegment(id);
  const product = await getStorefrontProduct(resolved.tenant.tenantId, productId);
  return product ? { tenantId: resolved.tenant.tenantId, product } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await loadProduct(params);
  if (!loaded) return notFoundMetadata("Product");
  const { product } = loaded;
  const description = safeSlice(product.description, 160);
  const image = product.images[0];
  return {
    title: product.name,
    description,
    // Canonical on the product's own path (relative: resolved against the request host, so each tenant
    // subdomain canonicalises to itself), shareable previews with the product photo when there is one.
    alternates: { canonical: productPath(product.id, product.name) },
    // F-2168: the share image is a 1200x630 derivative, not the original upload.
    openGraph: { title: product.name, description, type: "website", url: productPath(product.id, product.name), ...(image ? { images: [{ url: socialImageUrl(image) ?? image, alt: product.name, width: 1200, height: 630 }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: product.name, description, ...(image ? { images: [socialImageUrl(image) ?? image] } : {}) },
  };
}

export default async function ProductPage({ params }: Props) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;

  // SF1 perf: every read that needs only (tenantId, product id from the URL) starts NOW, concurrently with the product read itself, instead of
  // after it: this page used to cost product -> wave 1 -> wave 2 (each a ~300-560 ms Neon round trip). The ids are bound parameters inside
  // tenant-scoped (RLS + tenantId) queries, so an unknown id simply returns nothing; the [id]/layout.tsx answers 404 before any of it is rendered.
  const tenantId = resolved.tenant.tenantId;
  const { id: rawId } = await params;
  const productId = productIdFromSegment(rawId);
  const productPromise = getStorefrontProduct(tenantId, productId);
  // SRS 3.14.8 / 3.14.10 are Standard+: one plan read feeds both the back-in-stock opt-in and the volume tiers.
  const planPromise = requirePlan(tenantId, "standard");
  const customerPromise = getStorefrontCustomer(tenantId);
  const volumePromise = planPromise.then((std) =>
    std ? withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { id: productId, tenantId }, select: { price: true, priceBreaks: true, currency: true } })) : null
  );
  const kitsPromise = planPromise.then((std) =>
    std
      ? listAvailableKitsForProduct(tenantId, productId) // F-2146: only kits that can be bought right now
      : ([] as { id: string; name: string }[])
  );
  const eligiblePromise = customerPromise.then((c) => (c ? canReview(tenantId, c.id, productId) : false));
  const [product, policies, isStandardPlus, customer, reviewData, doseConfigured, doseDisabled, volume, kits, eligible] = await Promise.all([
    productPromise,
    getStorePolicies(tenantId),
    planPromise,
    customerPromise,
    // SRS 3.3.3a: public verified-purchase reviews (hidden ones excluded).
    listPublicReviews(tenantId, productId),
    // "Calculate my dose" deep link: this product must be set up in the calculator (cheap existence read)...
    withTenantContext(tenantId, (tx) => tx.productDosageConfig.findFirst({ where: { tenantId, productId }, select: { id: true, preHarvestDays: true, reentryHours: true, guidanceSource: true, guidanceVerifiedAt: true, maxDoseValue: true } })).catch(() => null),
    // ...and the store's calculator page must be enabled.
    getDisabledPageKeys(tenantId).then((keys) => keys.includes("precision-dose")).catch(() => true),
    volumePromise,
    kitsPromise,
    eligiblePromise,
  ]);
  if (!product) notFound();
  const backInStockEnabled = product.stock <= 0 && isStandardPlus;

  // Only these genuinely depend on the product row (its category) or on the combination of customer + product state.
  const related = await getRelatedProducts(tenantId, product);
  const [savedIds, initialWatching] = await Promise.all([
    // Module 12.5: ONE batched query covers the main heart and every related-card heart (tenant + customer scoped); guests skip it.
    customer ? getWishlistedIds(tenantId, customer.id, [product.id, ...related.map((r) => r.id)]) : Promise.resolve([] as string[]),
    customer && backInStockEnabled ? isWatching(tenantId, customer.id, product.id) : Promise.resolve(false),
  ]);
  const initialSaved = savedIds.includes(product.id);
  const basePrice = volume ? Number(volume.price) : 0;
  const volumeTiers = volume
    ? parsePriceBreaks(volume.priceBreaks)
        .filter((t) => toCents(t.price) < toCents(basePrice))
        .map((t) => ({ ...t, priceLabel: formatPrice(t.price.toFixed(2), volume.currency) }))
    : [];
  const safety = doseConfigured ? safetyFactsFrom(doseConfigured) : null; // F-1007
  const regDetails = await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { id: productId, tenantId }, select: { activeIngredient: true, formulation: true, registrationNumber: true, registrationCountry: true, stockExpiryDate: true, packLabel: true, packSize: true, packUnit: true, targetCrops: true, price: true, currency: true, dangerousGoods: true } })).catch(() => null); // F-1730
  const unitPrice = regDetails ? pricePerBaseUnit(Number(regDetails.price), regDetails.packSize == null ? null : Number(regDetails.packSize), regDetails.packUnit) : null; // F-1013
  const doseHref = doseDisabled || !doseConfigured ? null : `/precision-dose?product=${encodeURIComponent(product.id)}`;
  const h = await headers();
  const host = (h.get("host") ?? "").toLowerCase();
  const origin = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}`;
  const chrome = await getStorefrontChromeData(tenantId).catch(() => null);
  const ld = buildProductJsonLd({
    origin,
    storeName: chrome?.tenantName ?? null,
    product,
    reviews: { count: reviewData.count, average: reviewData.average, items: reviewData.reviews },
  });
  const reviewState = customer ? (eligible ? "can_review" : "none") : "sign_in";
  const editMode = await isEditModeFor(tenantId); // 17.10 10.3b: false for every visitor => passthrough shell, identical HTML

  return (
    <TemplateShell pageKey="product-detail" tenantId={tenantId} editMode={editMode} regionId="product-core" regionLabel="Gallery, title, price, stock, variants, add to cart (live)">
    <ProductDetailsClient
      product={{ ...product, rating: reviewData.count > 0 && reviewData.average !== null ? Number(reviewData.average).toFixed(1) : null, reviewCount: reviewData.count }}
      related={related}
      backInStockEnabled={backInStockEnabled}
      isCustomer={customer !== null}
      accountEmail={customer?.email}
      initialSaved={initialSaved}
      relatedSavedIds={savedIds.filter((id) => id !== product.id)}
      initialWatching={initialWatching}
      volumeTiers={volumeTiers}
      basePrice={basePrice}
      currency={volume?.currency ?? "USD"}
      kits={kits}
      doseHref={doseHref}
      reviewCount={reviewData.count}
      deliveryNote={policies.deliveryLeadTime}
      returnNote={returnWindowSummary(policies)}
      minimumOrder={policies.minimumOrderAmount}
    >
    {regDetails && (regDetails.activeIngredient || regDetails.formulation || regDetails.registrationNumber || regDetails.stockExpiryDate || regDetails.packLabel || unitPrice || regDetails.targetCrops.length > 0 || regDetails.dangerousGoods) && (
      <section aria-labelledby="reg-heading" className="mx-auto mt-6 w-full max-w-6xl px-4 sm:px-6">
        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <h2 id="reg-heading" className="text-base font-semibold">Product details</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {regDetails.activeIngredient && <div><dt className="text-muted-foreground">Active ingredient</dt><dd className="font-medium">{regDetails.activeIngredient}</dd></div>}
            {regDetails.formulation && <div><dt className="text-muted-foreground">Formulation</dt><dd className="font-medium">{regDetails.formulation}</dd></div>}
            {regDetails.dangerousGoods && <div className="sm:col-span-2"><dt className="text-muted-foreground">Transport</dt><dd className="font-medium">Dangerous goods: delivered only by carriers permitted to carry hazardous goods.</dd></div>}
            {regDetails.targetCrops.length > 0 && <div className="sm:col-span-2"><dt className="text-muted-foreground">Crops on the label</dt><dd className="font-medium">{regDetails.targetCrops.join(", ")}</dd></div>}
            {unitPrice && <div><dt className="text-muted-foreground">Price per {unitPrice.per}</dt><dd className="font-medium">{formatPrice(unitPrice.amount.toFixed(2), regDetails?.currency ?? "USD")}</dd></div>}
            {regDetails.packLabel && <div><dt className="text-muted-foreground">One unit is</dt><dd className="font-medium">{regDetails.packLabel}</dd></div>}
            {regDetails.stockExpiryDate && <div><dt className="text-muted-foreground">Best before</dt><dd className="font-medium">{regDetails.stockExpiryDate.toISOString().slice(0, 10)}</dd></div>}
            {regDetails.registrationNumber && <div><dt className="text-muted-foreground">Registration number</dt><dd className="font-medium">{regDetails.registrationNumber}{regDetails.registrationCountry ? ` (${regDetails.registrationCountry})` : ""}</dd></div>}
          </dl>
        </div>
      </section>
    )}
    {safety && (
      <section aria-labelledby="safety-heading" className="mx-auto mt-6 w-full max-w-6xl px-4 sm:px-6">
        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <h2 id="safety-heading" className="text-base font-semibold">Safety intervals</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {safety.preHarvestDays !== null && (
              <div><dt className="text-muted-foreground">Pre-harvest interval</dt><dd className="font-medium">{safety.preHarvestDays} {safety.preHarvestDays === 1 ? "day" : "days"} between the last application and harvest</dd></div>
            )}
            {safety.reentryHours !== null && (
              <div><dt className="text-muted-foreground">Re-entry interval</dt><dd className="font-medium">{safety.reentryHours} {safety.reentryHours === 1 ? "hour" : "hours"} before people may re-enter a treated field</dd></div>
            )}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Source: {safety.source}. Always follow the product label.</p>
        </div>
      </section>
    )}
    {/* schema.org Product + Offer + BreadcrumbList (absolute urls, real reviews only; see lib/seo/product-jsonld.ts). */}
    {ld.map((o, i) => (
      <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldScriptJson(o) }} />
    ))}
    <ProductReviews productId={product.id} reviews={reviewData.reviews} count={reviewData.count} average={reviewData.average} state={reviewState} signInHref={`/login?returnTo=${encodeURIComponent(`${productPath(product.id, product.name)}#reviews-heading`)}`} />
    <BlockSlot slot="below-details" editMode={editMode} />
    </ProductDetailsClient>
    </TemplateShell>
  );
}
