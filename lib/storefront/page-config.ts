import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { unstable_cache } from "next/cache";
import { withTenantContext } from "@/lib/auth-db";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { homeContentCacheTag } from "@/lib/storefront/home-content";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { TOGGLEABLE_PAGE_KEYS, type PageKey } from "@/lib/cms/shared";

// Module 9.6 - the Storefront's READ side of PageConfig (SRS 3.10.3 visibility + 3.10.4 SEO).
// Cached in the Data Cache under the SAME `section-content:{tenantId}` tag the CMS writers already
// invalidate (invalidateHomeContentCache) - PageConfig and SectionContent share one tag by design
// (PROJECT-STATE Module 7.2 binding rule), so a toggle/SEO save is live on the very next render.

export type StorefrontPageConfig = {
  isEnabled: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
};

type ConfigMap = Record<string, StorefrontPageConfig>;

async function readConfigs(tenantId: string): Promise<ConfigMap> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.pageConfig.findMany({
      where: { tenantId },
      select: { pageKey: true, isEnabled: true, metaTitle: true, metaDescription: true, ogImage: true },
    })
  );
  const map: ConfigMap = {};
  for (const r of rows) map[r.pageKey] = { isEnabled: r.isEnabled, metaTitle: r.metaTitle, metaDescription: r.metaDescription, ogImage: r.ogImage };
  return map;
}

/** Never throws: a failed read degrades to "everything enabled, no SEO overrides". */
export async function getPageConfigMap(tenantId: string): Promise<ConfigMap> {
  try {
    if (await isEditModeFor(tenantId)) return await readConfigs(tenantId); // editor canvas: fresh, uncached (17.3 step 2)
    return await unstable_cache(() => readConfigs(tenantId), ["storefront-page-config", tenantId], {
      tags: [homeContentCacheTag(tenantId)],
      revalidate: 300,
    })();
  } catch (err) {
    console.error("[storefront] PageConfig read failed; treating every page as enabled", err);
    return {};
  }
}

/** The optional pages this tenant has switched off (drives the navbar AND the 404 gate). */
export async function getDisabledPageKeys(tenantId: string): Promise<string[]> {
  const map = await getPageConfigMap(tenantId);
  return TOGGLEABLE_PAGE_KEYS.filter((k) => map[k]?.isEnabled === false);
}

/**
 * Call at the top of every OPTIONAL page's segment layout. A disabled page renders this store's own
 * tenant-aware 404 (app/(storefront)/not-found.tsx) - identical for every visitor, with no special
 * recovery flow for bookmarks (SRS 3.10.3). Core commerce pages never call this.
 */
export async function assertStorefrontPageEnabled(pageKey: (typeof TOGGLEABLE_PAGE_KEYS)[number]): Promise<void> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return; // the root layout renders the block page
  const map = await getPageConfigMap(resolved.tenant.tenantId);
  if (map[pageKey]?.isEnabled === false) notFound();
}

/**
 * SRS 3.10.4: per-page metaTitle / metaDescription / ogImage feeding generateMetadata(). Returns {}
 * when the tenant set nothing so the surrounding metadata (layout title template) stays in effect.
 */
export async function buildPageMetadata(pageKey: PageKey): Promise<Metadata> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return {};
  const cfg = (await getPageConfigMap(resolved.tenant.tenantId))[pageKey];
  if (!cfg) return {};
  // SF-A: a page-level openGraph replaces the layout default, so without its own social image fall back to the tenant logo here.
  const ogImage = cfg.ogImage ?? (cfg.metaTitle || cfg.metaDescription ? (await getStorefrontTheme(resolved.tenant.tenantId)).logoUrl : null);
  const md: Metadata = {};
  if (cfg.metaTitle) md.title = { absolute: cfg.metaTitle };
  if (cfg.metaDescription) md.description = cfg.metaDescription;
  if (cfg.metaTitle || cfg.metaDescription || ogImage) {
    md.openGraph = {
      ...(cfg.metaTitle ? { title: cfg.metaTitle } : {}),
      ...(cfg.metaDescription ? { description: cfg.metaDescription } : {}),
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    };
  }
  return md;
}
