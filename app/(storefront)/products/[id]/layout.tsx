import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontProduct } from "@/lib/storefront/catalog";

// SF1: a missing/hidden/foreign product must answer HTTP 404. This segment's loading.tsx wraps the PAGE in
// Suspense (status is sent before the page can call notFound()), so the existence check lives in this layout,
// which sits outside that boundary. getStorefrontProduct is React-cache()d: the page reuses the same read.
export default async function ProductIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return children;
  const { id } = await params;
  let productId = id;
  try {
    productId = decodeURIComponent(id);
  } catch {
    /* malformed percent-encoding: look up as-is, it will not match */
  }
  if (!(await getStorefrontProduct(resolved.tenant.tenantId, productId))) notFound();
  return children;
}
