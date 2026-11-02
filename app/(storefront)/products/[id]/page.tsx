import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getRelatedProducts, getStorefrontProduct } from "@/lib/storefront/catalog";
import { requirePlan } from "@/lib/guards/require-plan";
import { withTenantContext } from "@/lib/auth-db";
import { formatPrice } from "@/lib/storefront/home-catalog";
import { parsePriceBreaks, toCents } from "@/lib/pricing/volume-pricing";
import ProductDetailsClient from "./ProductDetailsClient";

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
  let productId = id;
  try {
    productId = decodeURIComponent(id);
  } catch {
    // Malformed percent-encoding: look it up as-is (it will simply not match → 404).
  }
  const product = await getStorefrontProduct(resolved.tenant.tenantId, productId);
  return product ? { tenantId: resolved.tenant.tenantId, product } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await loadProduct(params);
  if (!loaded) return { title: "Product not found", robots: { index: false, follow: false } };
  return { title: loaded.product.name, description: loaded.product.description.slice(0, 160) };
}

export default async function ProductPage({ params }: Props) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;

  const loaded = await loadProduct(params);
  if (!loaded) notFound();
  const { tenantId, product } = loaded;

  const [related, backInStockEnabled, customer] = await Promise.all([
    getRelatedProducts(tenantId, product),
    // SRS 3.14.8 is Standard+. Only matters for an out-of-stock product; the opt-in action
    // re-verifies this server-side regardless of what the page rendered.
    product.stock <= 0 ? requirePlan(tenantId, "standard") : Promise.resolve(false),
    product.stock <= 0 ? getStorefrontCustomer(tenantId) : Promise.resolve(null),
  ]);

  // Module 12.4: tiers are read fresh and shown ONLY on Standard+ (leftover data after a downgrade never displays).
  const volume = (await requirePlan(tenantId, "standard"))
    ? await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { id: product.id, tenantId }, select: { price: true, priceBreaks: true, currency: true } }))
    : null;
  const basePrice = volume ? Number(volume.price) : 0;
  const volumeTiers = volume
    ? parsePriceBreaks(volume.priceBreaks)
        .filter((t) => toCents(t.price) < toCents(basePrice))
        .map((t) => ({ ...t, priceLabel: formatPrice(t.price.toFixed(2), volume.currency) }))
    : [];

  return (
    <ProductDetailsClient
      product={product}
      related={related}
      backInStockEnabled={backInStockEnabled}
      isCustomer={customer !== null}
      volumeTiers={volumeTiers}
      basePrice={basePrice}
    />
  );
}
