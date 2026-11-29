import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontProduct } from "@/lib/storefront/catalog";
import { permanentRedirect } from "next/navigation";
import { productIdFromSegment, productSegment } from "@/lib/product-slug";

// SF1: a missing/hidden/foreign product must answer HTTP 404. This segment's loading.tsx wraps the PAGE in
// Suspense (status is sent before the page can call notFound()), so the existence check lives in this layout,
// which sits outside that boundary. getStorefrontProduct is React-cache()d: the page reuses the same read.
export default async function ProductIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return children;
  const { id } = await params;
  const productId = productIdFromSegment(id);
  const product = await getStorefrontProduct(resolved.tenant.tenantId, productId);
  if (!product) notFound();
  // F-1021: old bare-id URLs and stale slugs (after a rename) redirect permanently to the canonical readable URL.
  let current = id;
  try { current = decodeURIComponent(id); } catch { /* keep raw */ }
  const canonical = productSegment(product.id, product.name);
  if (current !== canonical) permanentRedirect("/products/" + canonical);
  return children;
}
