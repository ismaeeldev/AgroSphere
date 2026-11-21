import type { Prisma } from "@prisma/client";
import type { SectionContent } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cachedRead } from "@/lib/marketing-cache";
import { HOME_SECTIONS, FEATURES_SECTIONS, PRICING_SECTIONS, ABOUT_SECTIONS, SECURITY_SECTIONS, type SeedSection } from "../prisma/seed/marketing-content";
import { withTenantContext } from "@/lib/auth-db";

// Shared query for every Marketing Site page's platform-owned (tenantId: null) SectionContent
// rows — Home (4.2) and Features (4.3) originally had their own near-identical inline
// implementations of this exact query; consolidated here once a third page (About, 4.7) needed
// the same shape, per SRS 0.3e's reuse discipline (factor out on the third instance, not
// preemptively on the second).
//
// Direct Prisma query, NOT through withTenantContext/withPlatformContext (Module 3.1) — every
// caller of this function runs with no tenant OR platform session context at all, a genuinely
// public, unauthenticated read. Relies on SectionContent's RLS policy correctly returning
// tenantId IS NULL rows even with zero app.tenant_id set (SRS 1.11), per the policy's
// current_setting(..., true) missing-ok flag.
// Built-in default content (the exact copy the marketing seed publishes). Used ONLY when the database read fails, so a DB
// timeout (cold Neon connection, build-time prerender) can never fail the build or show an error page on a public marketing page.
const DEFAULTS: Record<string, SeedSection[]> = {
  home: HOME_SECTIONS,
  features: FEATURES_SECTIONS,
  pricing: PRICING_SECTIONS,
  about: ABOUT_SECTIONS,
  security: SECURITY_SECTIONS,
};

export function defaultSections(pageKey: string): SectionContent[] {
  return (DEFAULTS[pageKey] ?? []).map((d, i) => ({
    id: `default-${pageKey}-${d.sectionKey}`,
    pageKey: d.pageKey,
    sectionKey: d.sectionKey,
    order: d.order ?? i,
    headline: d.headline,
    subheadline: d.subheadline ?? null,
    body: d.body ?? null,
    imageUrl: d.imageUrl ?? null,
    isVisible: true,
    tenantId: null,
    locale: "en",
  })) as unknown as SectionContent[];
}

export async function getPageSections(pageKey: string): Promise<SectionContent[]> {
  try {
    return await cachedRead(`sections:${pageKey}`, () => prisma.sectionContent.findMany({
      where: publishedSectionsWhere(pageKey, null),
      orderBy: { order: "asc" },
    }));
  } catch (err) {
    console.warn(`[marketing-content] DB read failed for page "${pageKey}", serving built-in default content: ${err instanceof Error ? err.message : "unknown error"}`);
    return defaultSections(pageKey);
  }
}

// The ONE definition of "the published rows of a page" — shared by the platform (tenantId null)
// read above and the tenant-owned read below, so the two can never drift apart.
function publishedSectionsWhere(
  pageKey: string,
  tenantId: string | null,
  opts: { includeHidden?: boolean; locale?: string } = {}
): Prisma.SectionContentWhereInput {
  return {
    pageKey,
    tenantId,
    ...(opts.locale ? { locale: opts.locale } : {}),
    ...(opts.includeHidden ? {} : { isVisible: true }),
    publishedAt: { not: null },
    supersededAt: null, // Module 9.6: superseded revisions are history, never live
  };
}

// Module 7.2 — the tenant-owned counterpart of getPageSections (the Storefront Home page is the
// first reader; Module 9's CMS editor is the writer). Two load-bearing details:
//
//  - Runs inside withTenantContext: SectionContent has RLS, and a tenant row is only visible with
//    app.tenant_id set to that tenant.
//  - `tenantId` is filtered EXPLICITLY, not left to RLS: the policy is
//    `tenantId IS NULL OR tenantId = app.tenant_id`, so under a tenant context RLS ALSO admits the
//    platform's own tenantId-NULL rows — and the Marketing Site's pageKey is "home" too. Without
//    this filter, the Marketing Site's "This is a real AgroSphere store." hero row would be read
//    as this tenant's hero.
//
// `includeHidden` returns isVisible=false rows as well, so a caller can tell "the tenant hid this
// section" (omit it) apart from "the row is missing" (fall back to the global default).
export async function getTenantPageSections(
  tenantId: string,
  pageKey: string,
  opts: { includeHidden?: boolean; locale?: string } = {}
) {
  return withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: publishedSectionsWhere(pageKey, tenantId, opts),
      orderBy: { order: "asc" },
    })
  );
}
