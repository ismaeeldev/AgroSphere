import { Prisma, type SectionContent } from "@prisma/client";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { purgeCaseStudyImages } from "@/lib/case-studies/service";
import { releasableUrls } from "./image-references";
import { assertFresh, versionOfDate } from "./concurrency";
import { withTenantContext } from "@/lib/auth-db";
import { invalidateHomeContentCache } from "@/lib/storefront/home-content";
import { HOME_SECTION_DEFAULTS, type HomeSectionKey } from "@/lib/storefront/home-content-defaults";
import { ABOUT_EDITOR_DEFAULTS } from "@/lib/storefront/about-content";
import {
  CMS_LOCALE,
  SECTION_INVENTORY,
  type PageEditorDTO,
  type PageKey,
  type SectionEditorDTO,
  type VersionDTO,
} from "./shared";

// Module 9.6 - the WRITE side of SectionContent (SRS 3.10.2 / 3.10.2a).
//
// Row model per (tenant, pageKey, sectionKey, locale):
//   live     : publishedAt NOT NULL, supersededAt NULL      (at most one - partial unique index)
//   draft    : publishedAt NULL                              (at most one - partial unique index)
//   history  : publishedAt NOT NULL, supersededAt NOT NULL   (every prior published revision)
// Save Draft NEVER touches the live row. Publish supersedes the live row and promotes the draft.
// Reorder writes `order` to the live AND draft rows together, immediately, in one transaction.

type Tx = Prisma.TransactionClient;

function scope(tenantId: string, pageKey: PageKey, sectionKey: string) {
  return { tenantId, pageKey, sectionKey, locale: CMS_LOCALE };
}

const LIVE = { publishedAt: { not: null }, supersededAt: null } as const;

function defaultOrder(pageKey: PageKey, sectionKey: string, indexInInventory: number): number {
  if (pageKey === "home" && sectionKey in HOME_SECTION_DEFAULTS) return HOME_SECTION_DEFAULTS[sectionKey as HomeSectionKey].order;
  return indexInInventory;
}

function toVersion(r: SectionContent): VersionDTO {
  return {
    id: r.id,
    headline: r.headline,
    subheadline: r.subheadline,
    body: r.body,
    imageUrl: r.imageUrl,
    imageAlt: r.imageAlt,
    publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function loadPageEditor(tenantId: string, pageKey: PageKey): Promise<PageEditorDTO> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE },
      orderBy: [{ createdAt: "desc" }],
    })
  );
  const inventory = SECTION_INVENTORY[pageKey];
  const sections: SectionEditorDTO[] = inventory.map((spec, i) => {
    const mine = rows.filter((r) => r.sectionKey === spec.key);
    const live = mine.find((r) => r.publishedAt !== null && r.supersededAt === null) ?? null;
    const draft = mine.find((r) => r.publishedAt === null) ?? null;
    const history = mine
      .filter((r) => r.publishedAt !== null && r.supersededAt !== null)
      .sort((a, b) => b.publishedAt!.getTime() - a.publishedAt!.getTime())
      .map((r) => ({ id: r.id, publishedAt: r.publishedAt!.toISOString() }));
    let fallback: SectionEditorDTO["fallback"] = null;
    if (!live && !draft && pageKey === "home" && spec.key in HOME_SECTION_DEFAULTS) {
      const d = HOME_SECTION_DEFAULTS[spec.key as HomeSectionKey];
      fallback = { headline: d.headline, subheadline: d.subheadline || null, body: JSON.stringify(d.body), imageUrl: d.imageUrl, imageAlt: null };
    }
    if (!live && !draft && pageKey === "about" && spec.key in ABOUT_EDITOR_DEFAULTS) {
      // SF3: the About page is opt-in. The editor starts from neutral template copy; nothing is published until the owner publishes it.
      const d = ABOUT_EDITOR_DEFAULTS[spec.key];
      fallback = { headline: d.headline, subheadline: d.subheadline || null, body: d.body, imageUrl: null, imageAlt: null };
    }
    return {
      sectionKey: spec.key,
      order: live?.order ?? draft?.order ?? defaultOrder(pageKey, spec.key, i),
      live: live ? toVersion(live) : null,
      draft: draft ? toVersion(draft) : null,
      fallback,
      history,
    };
  });
  const idx = new Map(inventory.map((s, i) => [s.key, i]));
  sections.sort((a, b) => a.order - b.order || idx.get(a.sectionKey)! - idx.get(b.sectionKey)!);
  return { pageKey, sections };
}

export interface DraftContent {
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
}

async function upsertDraft(
  tx: Tx,
  tenantId: string,
  pageKey: PageKey,
  sectionKey: string,
  content: DraftContent,
  revisionOf: string | null
): Promise<SectionContent> {
  const existing = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), publishedAt: null } });
  if (existing) {
    // Guarded on publishedAt IS NULL: a publish that promoted this draft between the read above and this
    // write must never have its now-LIVE row silently rewritten by a late Save Draft. When the guard
    // matches nothing, fall through and start a fresh pending draft on top of the new live row.
    const upd = await tx.sectionContent.updateMany({ where: { id: existing.id, publishedAt: null }, data: { ...content, revisionOf } });
    if (upd.count === 1) return tx.sectionContent.findUniqueOrThrow({ where: { id: existing.id } });
    revisionOf = null;
  }
  const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE } });
  const idx = SECTION_INVENTORY[pageKey].findIndex((s) => s.key === sectionKey);
  return tx.sectionContent.create({
    data: {
      ...scope(tenantId, pageKey, sectionKey),
      ...content,
      order: live?.order ?? defaultOrder(pageKey, sectionKey, Math.max(idx, 0)),
      isVisible: live?.isVisible ?? true,
      publishedAt: null,
      revisionOf: revisionOf ?? live?.id ?? null,
    },
  });
}

export async function saveDraft(tenantId: string, pageKey: PageKey, sectionKey: string, content: DraftContent, expectedVersion?: unknown): Promise<VersionDTO> {
  let replaced: string[] = [];
  const run = () =>
    withTenantContext(tenantId, async (tx) => {
      const existing = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), publishedAt: null }, select: { updatedAt: true, imageUrl: true } });
      assertFresh(expectedVersion, versionOfDate(existing?.updatedAt)); // 409 stale_edit when another editor saved this draft since it was loaded
      const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE }, select: { id: true } });
      const saved = await upsertDraft(tx, tenantId, pageKey, sectionKey, content, live?.id ?? null);
      // A draft image that was replaced / removed is released and destroyed, unless the live version, an older (revertable) version or anything else still uses it.
      replaced = await releasableUrls(tx, tenantId, removedUrls([existing?.imageUrl], [saved.imageUrl]));
      await releaseAssetsTx(tx, tenantId, replaced);
      return saved;
    });
  let row: SectionContent;
  try {
    row = await run();
  } catch (err) {
    // Two concurrent first-saves: the second hits section_content_draft_unique; the retry updates the winner.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") row = await run();
    else throw err;
  }
  if (replaced.length) void purgeCaseStudyImages(tenantId, replaced).catch(() => undefined);
  invalidateHomeContentCache(tenantId);
  return toVersion(row);
}

export type PublishResult = { kind: "ok"; version: VersionDTO } | { kind: "no_draft" } | { kind: "conflict" };

export async function publishDraft(tenantId: string, pageKey: PageKey, sectionKey: string): Promise<PublishResult> {
  const result = await withTenantContext(tenantId, async (tx): Promise<PublishResult> => {
    // Same row lock, same canonical order as reorderSections: a reorder that commits between our read of the live row and the update below could otherwise be undone
    // (the promoted draft would inherit a stale order, leaving two sections with the same position).
    await tx.$queryRaw`SELECT "id" FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} AND "locale" = ${CMS_LOCALE} AND "supersededAt" IS NULL ORDER BY "sectionKey", "publishedAt" ASC NULLS LAST FOR UPDATE`;
    const draft = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), publishedAt: null } });
    if (!draft) return { kind: "no_draft" };
    const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE } });
    const now = new Date();
    if (live) {
      const sup = await tx.sectionContent.updateMany({ where: { id: live.id, supersededAt: null }, data: { supersededAt: now } });
      if (sup.count !== 1) return { kind: "conflict" };
    }
    // Re-read the CURRENT order at publish time (the live row, which reorders keep in sync) - never the
    // value captured when the draft was first created.
    const promoted = await tx.sectionContent.updateMany({
      where: { id: draft.id, publishedAt: null },
      data: {
        publishedAt: now,
        order: live?.order ?? draft.order,
        revisionOf: live?.id ?? draft.revisionOf,
        isVisible: live?.isVisible ?? draft.isVisible,
      },
    });
    if (promoted.count !== 1) throw new Error("publish_conflict"); // rolls back the supersede above
    const row = await tx.sectionContent.findUniqueOrThrow({ where: { id: draft.id } });
    return { kind: "ok", version: toVersion(row) };
  }).catch((err): PublishResult => {
    if (err instanceof Error && err.message === "publish_conflict") return { kind: "conflict" };
    throw err;
  });
  if (result.kind === "ok") invalidateHomeContentCache(tenantId);
  return result;
}

export type RevertResult = { kind: "ok"; version: VersionDTO } | { kind: "not_found" };

/** Copies an old published revision's content into the (single) pending draft - never republishes the old row. */
export async function revertToRevision(tenantId: string, pageKey: PageKey, sectionKey: string, revisionId: string): Promise<RevertResult> {
  const result = await withTenantContext(tenantId, async (tx): Promise<RevertResult> => {
    const old = await tx.sectionContent.findFirst({
      where: { id: revisionId, ...scope(tenantId, pageKey, sectionKey), publishedAt: { not: null } },
    });
    if (!old) return { kind: "not_found" };
    const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE }, select: { id: true } });
    const row = await upsertDraft(
      tx,
      tenantId,
      pageKey,
      sectionKey,
      { headline: old.headline, subheadline: old.subheadline, body: old.body, imageUrl: old.imageUrl, imageAlt: old.imageAlt },
      live?.id ?? old.id
    );
    return { kind: "ok", version: toVersion(row) };
  });
  if (result.kind === "ok") invalidateHomeContentCache(tenantId);
  return result;
}

export type ReorderResult = { kind: "ok" } | { kind: "invalid_set" } | { kind: "sections_not_published"; missing: string[] };

/**
 * Permutes the page's EXISTING order values among its sections (so Home's fixed Categories/Products
 * slots at 1 and 2 keep their place), writing the same value to the live row and any draft row of each
 * section in ONE transaction. Immediate: no publish step.
 */
export async function reorderSections(tenantId: string, pageKey: PageKey, orderedKeys: string[]): Promise<ReorderResult> {
  const inventory = SECTION_INVENTORY[pageKey];
  const expected = new Set(inventory.map((s) => s.key));
  if (orderedKeys.length !== expected.size || new Set(orderedKeys).size !== expected.size || orderedKeys.some((k) => !expected.has(k))) {
    return { kind: "invalid_set" };
  }
  const result = await withTenantContext(tenantId, async (tx): Promise<ReorderResult> => {
    // Serialize concurrent reorders (two tabs / two editors) on the page's rows, locked in ONE canonical
    // order (section, then live before draft - the same live->draft order publishDraft uses). Without it two
    // reorders walking the rows in different orders deadlock and the loser fails with a 500.
    await tx.$queryRaw`SELECT "id" FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} AND "locale" = ${CMS_LOCALE} AND "supersededAt" IS NULL ORDER BY "sectionKey", "publishedAt" ASC NULLS LAST FOR UPDATE`;
    const rows = await tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null },
      select: { sectionKey: true, order: true, publishedAt: true },
    });
    const missing = inventory.filter((s) => !rows.some((r) => r.sectionKey === s.key)).map((s) => s.key);
    if (missing.length > 0) return { kind: "sections_not_published", missing };
    const current = (key: string) => {
      const mine = rows.filter((r) => r.sectionKey === key);
      return (mine.find((r) => r.publishedAt !== null) ?? mine[0]).order;
    };
    const slots = inventory.map((s) => current(s.key)).sort((a, b) => a - b);
    for (let i = 0; i < orderedKeys.length; i++) {
      await tx.sectionContent.updateMany({
        where: { tenantId, pageKey, locale: CMS_LOCALE, sectionKey: orderedKeys[i], supersededAt: null },
        data: { order: slots[i] },
      });
    }
    return { kind: "ok" };
  });
  if (result.kind === "ok") invalidateHomeContentCache(tenantId);
  return result;
}
