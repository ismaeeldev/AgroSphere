import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getCustomPageBySlug } from "@/lib/cms/custom-pages";
import { isDraftReadFor, isEditModeFor } from "@/lib/cms/edit-mode";
import { getPageConfigMap } from "@/lib/storefront/page-config";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { BlockSlot } from "@/components/storefront/edit/BlockSlot";
import { SlotBlocks } from "@/components/storefront/edit/SlotBlocks";
import { EditModeBridgeLoader } from "@/components/storefront/edit/EditModeBridgeLoader";
import { checkSlug } from "@/lib/cms/custom-pages-shared";
import type { PageKey } from "@/lib/cms/shared";

// Module 17 / 17.13: /p/[slug], an owner-made page (Kind A: a stack of blocks, no functional region). Server component.
//  - published page: its LIVE blocks; unknown or unpublished slug: the store's normal 404 (the editor canvas / a preview token may see the draft, noindex).
//  - a retired slug (CustomPage rename) redirects permanently (Next sends 308) to the page's current address for 90 days.
//  - SEO title / description / social image come from the page's PageConfig row (pageKey custom:<id>), falling back to the page title.
// Slug lookups run in the tenant context; the tenant comes from the proxy-resolved host only, so another tenant's slug is simply "unknown" here.
const SLUG_OK = (s: string) => /^[a-z0-9-]{1,60}$/.test(s);

type Params = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const tenantId = resolved.tenant.tenantId;
  if (!SLUG_OK(slug)) return { tenantId, page: null, redirectTo: null, fresh: false };
  const fresh = await isDraftReadFor(tenantId);
  const r = await getCustomPageBySlug(tenantId, slug, fresh);
  return { tenantId, ...r, fresh };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const l = await load(slug);
  if (!l?.page || (!l.page.isPublished && !l.fresh)) return { robots: { index: false, follow: false } };
  const cfg = (await getPageConfigMap(l.tenantId))[l.page.pageKey];
  const title = cfg?.metaTitle || l.page.title;
  const ogImage = cfg?.ogImage ?? (cfg?.metaTitle || cfg?.metaDescription ? (await getStorefrontTheme(l.tenantId)).logoUrl : null);
  const md: Metadata = { title: cfg?.metaTitle ? { absolute: cfg.metaTitle } : title };
  if (cfg?.metaDescription) md.description = cfg.metaDescription;
  md.openGraph = { title, ...(cfg?.metaDescription ? { description: cfg.metaDescription } : {}), ...(ogImage ? { images: [{ url: ogImage }] } : {}) };
  if (!l.page.isPublished) md.robots = { index: false, follow: false }; // editor preview of a draft page is never indexable
  return md;
}

export default async function CustomPageRoute({ params }: Params) {
  const { slug } = await params;
  const l = await load(slug);
  if (!l) return null;
  if (!l.page) {
    if (l.redirectTo && checkSlug(l.redirectTo).ok) permanentRedirect(`/p/${l.redirectTo}`);
    notFound();
  }
  if (!l.page.isPublished && !l.fresh) notFound();
  const editMode = await isEditModeFor(l.tenantId);
  const pageKey = l.page.pageKey as PageKey;
  return (
    <div className="min-h-svh bg-background pt-28 pb-20">
      {editMode && <EditModeBridgeLoader pageKey={pageKey} buildId={process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"} />}
      <BlockSlot slot="above-content" editMode={editMode}>
        <SlotBlocks pageKey={pageKey} slot="above-content" tenantId={l.tenantId} editMode={editMode} />
      </BlockSlot>
      <BlockSlot slot="below-content" editMode={editMode}>
        <SlotBlocks pageKey={pageKey} slot="below-content" tenantId={l.tenantId} editMode={editMode} />
      </BlockSlot>
    </div>
  );
}
