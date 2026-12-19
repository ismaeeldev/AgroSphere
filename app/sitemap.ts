import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { withTenantContext } from "@/lib/auth-db";
import { getDisabledPageKeys } from "@/lib/storefront/page-config";
import { LISTING_LABEL_RULE } from "@/lib/storefront/catalog";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { isAboutAvailable } from "@/lib/storefront/about-content";
import { getCustomPagesForSitemap } from "@/lib/cms/custom-pages";
import { classifyHost, marketingSitemap, tenantSitemap } from "@/lib/seo/robots-sitemap";

// Module 15.3: per-host sitemap. A tenant host lists ONLY that tenant's active products / published case studies (read inside
// that tenant's RLS context, tenantId taken from the proxy's x-tenant-id), the platform host and staging list nothing.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.NEXT_PUBLIC_IS_STAGING === "true") return [];
  const h = await headers();
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const host = (h.get("host") ?? root).toLowerCase();
  const kind = classifyHost(host, root, process.env.PLATFORM_HOST ?? `admin.${root}`);
  const origin = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}`;
  if (kind === "platform") return [];
  if (kind === "marketing") return marketingSitemap(origin);
  const tenantId = h.get("x-tenant-id");
  if (!tenantId) return [];
  const resolved = await resolveStorefrontTenant();
  const plan = resolved.kind === "active" ? resolved.tenant.plan : undefined;
  const [disabledPages, products, caseStudies, bundles, customPages] = await Promise.all([
    getDisabledPageKeys(tenantId),
    // F-2182: a restricted product without its label is not advertised to search engines.
    withTenantContext(tenantId, (tx) => tx.product.findMany({ where: { tenantId, isActive: true, archivedAt: null, AND: [LISTING_LABEL_RULE] }, select: { id: true, name: true }, take: 5000 })),
    withTenantContext(tenantId, (tx) => tx.caseStudy.findMany({ where: { tenantId, isPublished: true }, select: { id: true, updatedAt: true }, take: 500 })),
    // F-2145: the same rows the storefront list shows (active and not flagged), so every advertised bundle page exists for a crawler.
    withTenantContext(tenantId, (tx) => tx.bundle.findMany({ where: { tenantId, isActive: true, needsAttention: false }, select: { id: true, updatedAt: true }, take: 200 })),
    getCustomPagesForSitemap(tenantId).catch(() => []), // 17.13: published custom pages only
  ]);
  return tenantSitemap({ origin, disabledPages, products, caseStudies, bundles, plan, aboutLive: await isAboutAvailable(), customPages });
}
