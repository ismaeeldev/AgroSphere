import { unstable_cache } from "next/cache";
import { withTenantContext } from "@/lib/auth-db";
import { CMS_LOCALE, type PageKey } from "@/lib/cms/shared";
import { isImageDecorative } from "@/lib/cms/style-schema";
import { isDraftReadFor } from "@/lib/cms/edit-mode";
import { homeContentCacheTag, pageContentCacheTag } from "@/lib/storefront/home-content";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";

// Module 16.3 (SRS 3.10.2) - the Storefront READ side of the tenant's SectionContent rows for every page OTHER
// than Home (Home has its own richer loader, lib/storefront/home-content.ts). Module 9.6's editor stores
// Headline / Subheadline / Body Text / Image per (page, section); before this module nothing outside Home read
// them, so a published edit of e.g. the Products page header never reached farmers.
//
// Same cache + invalidation contract as Home: tagged `section-content:{tenantId}` (every CMS save already calls
// invalidateHomeContentCache), with a 5-minute safety net. A request carrying a valid preview token for THIS
// tenant reads the pending draft instead, uncached (SRS 3.10.2a). Never throws: any failure degrades to "no
// override", i.e. the page's built-in copy.

export type SectionCopy = {
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  /** Module 17 layout columns, carried through unrendered (absent/null = unset). */
  blockType?: string | null;
  variant?: string | null;
  label?: string | null;
  style?: unknown;
  deviceVisibility?: unknown;
};
export type PageCopy = Record<string, SectionCopy>;

const REVALIDATE_SECONDS = 300;

const clean = (v: string | null): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t : null;
};

type Row = { sectionKey: string; headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt: string | null; isVisible: boolean; blockType?: string | null; variant?: string | null; label?: string | null; style?: unknown; deviceVisibility?: unknown };

function toCopy(rows: Row[]): PageCopy {
  const out: PageCopy = {};
  for (const r of rows) {
    if (!r.isVisible) continue;
    out[r.sectionKey] = { headline: clean(r.headline), subheadline: clean(r.subheadline), body: clean(r.body), imageUrl: clean(r.imageUrl), imageAlt: r.imageUrl && !isImageDecorative(r.style) ? clean(r.imageAlt) : null, blockType: r.blockType ?? null, variant: r.variant ?? null, label: r.label ?? null, style: r.style ?? null, deviceVisibility: r.deviceVisibility ?? null };
  }
  return out;
}

async function readLive(tenantId: string, pageKey: PageKey): Promise<Row[]> {
  return withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE, publishedAt: { not: null }, supersededAt: null },
      select: { sectionKey: true, headline: true, subheadline: true, body: true, imageUrl: true, imageAlt: true, isVisible: true, blockType: true, variant: true, label: true, style: true, deviceVisibility: true },
    }),
  );
}

async function readPreview(tenantId: string, pageKey: PageKey): Promise<Row[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null },
      orderBy: { createdAt: "desc" },
      select: { sectionKey: true, headline: true, subheadline: true, body: true, imageUrl: true, imageAlt: true, isVisible: true, blockType: true, variant: true, label: true, style: true, deviceVisibility: true },
    }),
  );
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.sectionKey) ? false : (seen.add(r.sectionKey), true))); // newest per section: draft wins
}

/** The current tenant's copy for `pageKey` (section key -> copy). `{}` when nothing was published or on any failure. */
export async function getPageCopy(pageKey: PageKey): Promise<PageCopy> {
  try {
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind !== "active") return {};
    const tenantId = resolved.tenant.tenantId;
    if (await isDraftReadFor(tenantId)) return toCopy(await readPreview(tenantId, pageKey));
    const rows = await unstable_cache(() => readLive(tenantId, pageKey), ["storefront-page-copy", tenantId, pageKey, CMS_LOCALE], {
      tags: [homeContentCacheTag(tenantId), pageContentCacheTag(tenantId, pageKey)],
      revalidate: REVALIDATE_SECONDS,
    })();
    return toCopy(rows);
  } catch (err) {
    console.error("[storefront] page copy read failed; using built-in copy", err instanceof Error ? err.name : "error");
    return {};
  }
}

/** Convenience for the "page-header" section every non-home page exposes. */
export async function getPageHeaderCopy(pageKey: PageKey): Promise<SectionCopy | null> {
  const c = (await getPageCopy(pageKey))["page-header"];
  return c && (c.headline || c.subheadline || c.body) ? c : null;
}

// ---- 17.10 10.3: owner-added (non-core) blocks per slot ------------------------------------------------------------------------------------------------
import { cache } from "react";
import type { BlockRow } from "@/components/storefront/blocks/block-data";

type SlotJson = { slots?: Record<string, unknown> };
const SLOT_NAME_RE = /^[a-z][a-z-]{1,30}$/;

async function readSlotBlocks(tenantId: string, pageKey: PageKey, draft: boolean): Promise<Record<string, BlockRow[]>> {
  const { layout, rows } = await withTenantContext(tenantId, async (tx) => {
    const layout = draft
      ? (await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey } }, select: { json: true } }))?.json
      : (await tx.pageRevision.findFirst({ where: { tenantId, pageKey }, orderBy: { publishedAt: "desc" }, select: { layoutJson: true } }))?.layoutJson;
    const rows = await tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null, blockType: { not: null }, ...(draft ? {} : { publishedAt: { not: null } }) },
      orderBy: { createdAt: "desc" },
      select: { sectionKey: true, headline: true, subheadline: true, body: true, imageUrl: true, imageAlt: true, isVisible: true, blockType: true, variant: true, style: true, deviceVisibility: true },
    });
    return { layout, rows };
  });
  const slots = (typeof layout === "object" && layout !== null ? (layout as SlotJson).slots : undefined) ?? {};
  const byKey = new Map<string, BlockRow>();
  for (const r of rows) if (!byKey.has(r.sectionKey)) byKey.set(r.sectionKey, r);
  const out: Record<string, BlockRow[]> = {};
  for (const [name, keys] of Object.entries(slots)) {
    if (!SLOT_NAME_RE.test(name) || !Array.isArray(keys)) continue;
    const list = keys.filter((k): k is string => typeof k === "string").map((k) => byKey.get(k)).filter((r): r is BlockRow => !!r && r.isVisible !== false);
    if (list.length) out[name] = list;
  }
  return out;
}

/** Owner-added blocks per slot name for the current tenant ({} when none, in edit mode the DRAFT layout). Never throws. Request-deduplicated. */
export const getSlotBlocks = cache(async (pageKey: PageKey): Promise<Record<string, BlockRow[]>> => {
  try {
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind !== "active") return {};
    const tenantId = resolved.tenant.tenantId;
    if (await isDraftReadFor(tenantId)) return await readSlotBlocks(tenantId, pageKey, true);
    return await unstable_cache(() => readSlotBlocks(tenantId, pageKey, false), ["storefront-slot-blocks", tenantId, pageKey], { tags: [homeContentCacheTag(tenantId), pageContentCacheTag(tenantId, pageKey)], revalidate: REVALIDATE_SECONDS })();
  } catch (err) {
    console.error("[storefront] slot blocks read failed; rendering none", err instanceof Error ? err.name : "error");
    return {};
  }
});
