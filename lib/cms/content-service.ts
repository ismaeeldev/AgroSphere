import { createHash } from "node:crypto";
import { Prisma, type SectionContent } from "@prisma/client";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { purgeCaseStudyImages } from "@/lib/case-studies/service";
import { cloudinaryFolderOf, releasableUrls } from "./image-references";
import { assertContentFresh, assertFresh, versionOfContent, versionOfDate } from "./concurrency";
import { withTenantContext } from "@/lib/auth-db";
import { invalidateHomeContentCache, invalidatePageContentCache } from "@/lib/storefront/home-content";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { getBlockDefinition, isCoreSection } from "./blocks/registry";
import { HOME_SECTION_DEFAULTS, type HomeSectionKey } from "@/lib/storefront/home-content-defaults";
import { ABOUT_EDITOR_DEFAULTS } from "@/lib/storefront/about-content";
import { globalEditorDefaults } from "./nav-model";
import {
  CMS_LOCALE,
  GLOBAL_PAGE_KEY,
  KIND_C_PAGE_KEYS,
  SECTION_INVENTORY,
  parseSectionInput,
  type SectionSpec,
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
    blockType: r.blockType,
    variant: r.variant,
    label: r.label,
    style: r.style,
    deviceVisibility: r.deviceVisibility,
    contentVersion: r.contentVersion,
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
    if (!live && !draft && (pageKey as string) === GLOBAL_PAGE_KEY && (spec.key === "header" || spec.key === "footer")) {
      // 17.10 10.4: the Header & footer form starts from the built-in menu / copy (what the storefront shows while nothing is stored).
      fallback = globalEditorDefaults()[spec.key];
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
  /** Module 17 layout columns: undefined = not sent (an existing draft keeps its value, a new draft inherits the live row's); null = clear. */
  blockType?: string | null;
  variant?: string | null;
  label?: string | null;
  style?: Prisma.InputJsonValue | null;
  deviceVisibility?: Prisma.InputJsonValue | null;
}

const LAYOUT_KEYS = ["blockType", "variant", "label", "style", "deviceVisibility"] as const;

/** The layout columns the caller actually sent (Json null -> Prisma.DbNull so the column is cleared, not stored as JSON null). */
function layoutData(content: DraftContent): Record<string, string | Prisma.InputJsonValue | typeof Prisma.DbNull | null> {
  const out: Record<string, unknown> = {};
  for (const k of LAYOUT_KEYS) {
    const v = content[k];
    if (v === undefined) continue;
    out[k] = v === null && (k === "style" || k === "deviceVisibility") ? Prisma.DbNull : v;
  }
  return out as Record<string, string | Prisma.InputJsonValue | typeof Prisma.DbNull | null>;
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
    const { headline, subheadline, body, imageUrl, imageAlt } = content;
    // A content write: contentVersion is bumped (layout-only reorders never reach this function).
    const upd = await tx.sectionContent.updateMany({
      where: { id: existing.id, publishedAt: null },
      data: { headline, subheadline, body, imageUrl, imageAlt, ...layoutData(content), revisionOf, contentVersion: { increment: 1 } },
    });
    if (upd.count === 1) return tx.sectionContent.findUniqueOrThrow({ where: { id: existing.id } });
    revisionOf = null;
  }
  const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE } });
  const idx = SECTION_INVENTORY[pageKey].findIndex((s) => s.key === sectionKey);
  const { headline, subheadline, body, imageUrl, imageAlt } = content;
  const inherited = live ? { blockType: live.blockType, variant: live.variant, label: live.label } : {};
  const inheritedJson = {
    ...(live?.style != null ? { style: live.style as Prisma.InputJsonValue } : {}),
    ...(live?.deviceVisibility != null ? { deviceVisibility: live.deviceVisibility as Prisma.InputJsonValue } : {}),
  };
  return tx.sectionContent.create({
    data: {
      ...scope(tenantId, pageKey, sectionKey),
      headline,
      subheadline,
      body,
      imageUrl,
      imageAlt,
      ...inherited,
      ...inheritedJson,
      ...layoutData(content),
      order: live?.order ?? defaultOrder(pageKey, sectionKey, Math.max(idx, 0)),
      isVisible: live?.isVisible ?? true,
      publishedAt: null,
      revisionOf: revisionOf ?? live?.id ?? null,
      // ABA guard: a new draft continues from the live row's counter, so a token held for a discarded/promoted draft can never match the replacement.
      contentVersion: live ? live.contentVersion + 1 : 0,
    },
  });
}

export async function saveDraft(
  tenantId: string,
  pageKey: PageKey,
  sectionKey: string,
  content: DraftContent,
  expectedVersion?: unknown,
  expectedContentVersion?: unknown,
  opts: { deferPurge?: boolean } = {}
): Promise<VersionDTO> {
  let replaced: string[] = [];
  const run = () =>
    withTenantContext(tenantId, async (tx) => {
      const existing = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), publishedAt: null }, select: { updatedAt: true, imageUrl: true, contentVersion: true } });
      // Module 17: the content-only token, when sent, replaces the updatedAt one (which also moves on layout-only writes).
      if (expectedContentVersion !== undefined && expectedContentVersion !== null) assertContentFresh(expectedContentVersion, versionOfContent(existing?.contentVersion));
      else assertFresh(expectedVersion, versionOfDate(existing?.updatedAt)); // 409 stale_edit when another editor saved this draft since it was loaded
      const live = await tx.sectionContent.findFirst({ where: { ...scope(tenantId, pageKey, sectionKey), ...LIVE }, select: { id: true } });
      const saved = await upsertDraft(tx, tenantId, pageKey, sectionKey, content, live?.id ?? null);
      // A draft image that was replaced / removed is released and destroyed, unless the live version, an older (revertable) version or anything else still uses it.
      // 17.17 s2.11: editor autosave (deferPurge) never releases/purges at edit time; the images are released after publishPage/discard.
      if (!opts.deferPurge) {
        replaced = await releasableUrls(tx, tenantId, removedUrls([existing?.imageUrl], [saved.imageUrl]));
        await releaseAssetsTx(tx, tenantId, replaced);
      }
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
  // Module 17 step 5b (17.17 s2.5): a DRAFT-ONLY write is invisible to visitors (preview/editor reads bypass the cache), so it must NOT invalidate - autosave would cause cache-miss storms.
  return toVersion(row);
}

export type PublishResult = { kind: "ok"; version: VersionDTO } | { kind: "no_draft" } | { kind: "conflict" };

export async function publishDraft(tenantId: string, pageKey: PageKey, sectionKey: string): Promise<PublishResult> {
  const result = await withTenantContext(tenantId, async (tx): Promise<PublishResult> => {
    // Module 17 lock order (17.17 s9.4): the PageLayoutDraft row FIRST, then the SectionContent query below, identical to publishPage.
    await lockPageLayout(tx, tenantId, pageKey);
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
  if (result.kind === "ok") {
    invalidateHomeContentCache(tenantId);
    if ((pageKey as string) === GLOBAL_PAGE_KEY) invalidatePageContentCache(tenantId, [GLOBAL_PAGE_KEY], [storefrontChromeCacheTag(tenantId)]);
  }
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
      {
        headline: old.headline,
        subheadline: old.subheadline,
        body: old.body,
        imageUrl: old.imageUrl,
        imageAlt: old.imageAlt,
        blockType: old.blockType,
        variant: old.variant,
        label: old.label,
        style: old.style === null ? null : (old.style as Prisma.InputJsonValue),
        deviceVisibility: old.deviceVisibility === null ? null : (old.deviceVisibility as Prisma.InputJsonValue),
      },
      live?.id ?? old.id
    );
    return { kind: "ok", version: toVersion(row) };
  });
  // Draft-only (copies into the pending draft, never republishes): no cache invalidation (17.17 s2.5).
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
    // Module 17 lock order (17.17 s9.4): the PageLayoutDraft row FIRST, then the SectionContent query below, identical to publishPage.
    await lockPageLayout(tx, tenantId, pageKey);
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

// =============================================================================================================================
// Module 17 step 4 - page-level publish (17.1 / 17.17 s2, s5, s9.4-9.9, s10).
//
// LOCK ORDER (every writer of a page's rows takes them in this order; 17.17 s9.4):
//   (1) the PageLayoutDraft row for (tenantId, pageKey): INSERT ... ON CONFLICT DO NOTHING, then SELECT ... FOR UPDATE   [lockPageLayout]
//       (publishPage with includeGlobal then does the same for pageKey "global" - always AFTER the page, never before)
//   (1b) pg_advisory_xact_lock(hashtext(tenantId || pageKey)): serialises new-block `order = max+1` allocation
//   (2) the existing SectionContent locking query, UNCHANGED (ordered by sectionKey, live before draft)
// reorderSections and publishDraft (the old form editor's writers) take (1) first too, so they can never deadlock against publishPage.
// saveDraft touches one draft row at a time and takes no page-wide lock; its guarded `publishedAt IS NULL` update turns a late save into a
// fresh pending draft on top of the new live row, so a save racing a publish is never lost.

type Json = Prisma.JsonValue;

/** Takes the page's PageLayoutDraft row lock (creating an empty placeholder `{}` row first when the page has never had one). */
export async function lockPageLayout(tx: Tx, tenantId: string, pageKey: string): Promise<{ json: Json; updatedAt: Date }> {
  await tx.$executeRaw`INSERT INTO "PageLayoutDraft" ("id","tenantId","pageKey","json","createdAt","updatedAt") VALUES (gen_random_uuid()::text, ${tenantId}, ${pageKey}, '{}'::jsonb, timezone('UTC', clock_timestamp()), timezone('UTC', clock_timestamp())) ON CONFLICT ("tenantId","pageKey") DO NOTHING`;
  const rows = await tx.$queryRaw<{ json: Json; updatedAt: Date }[]>`SELECT "json", "updatedAt" FROM "PageLayoutDraft" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} FOR UPDATE`;
  return rows[0];
}

/** Same lock, plus (1b) the advisory lock in the SAME round trip: serialises new-block order allocation per (tenant, page). */
async function lockPageLayoutWithAdvisory(tx: Tx, tenantId: string, pageKey: string): Promise<{ json: Json; updatedAt: Date }> {
  await tx.$executeRaw`INSERT INTO "PageLayoutDraft" ("id","tenantId","pageKey","json","createdAt","updatedAt") VALUES (gen_random_uuid()::text, ${tenantId}, ${pageKey}, '{}'::jsonb, timezone('UTC', clock_timestamp()), timezone('UTC', clock_timestamp())) ON CONFLICT ("tenantId","pageKey") DO NOTHING`;
  const rows = await tx.$queryRaw<{ json: Json; updatedAt: Date; locked: boolean }[]>`SELECT "json", "updatedAt", (pg_advisory_xact_lock(hashtext(${tenantId}::text || ${pageKey}::text)) IS NULL) AS "locked" FROM "PageLayoutDraft" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} FOR UPDATE`;
  return rows[0];
}

export type LayoutJson = { slots: Record<string, string[]>; hidden: string[]; removed: string[] };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The stored draft layout, or null when the page has none (placeholder `{}` row / no row). */
export function parseLayoutDraft(json: unknown): LayoutJson | null {
  if (!isObj(json) || !isObj(json.slots)) return null;
  const slots: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(json.slots)) slots[k] = strArr(v);
  return { slots, hidden: strArr(json.hidden), removed: strArr(json.removed) };
}

/** `draftLayoutVersion`: the PageLayoutDraft `updatedAt`, or "none" while the page has no draft layout. */
export function layoutVersionOf(row: { json: unknown; updatedAt: Date } | null | undefined): string {
  return row && parseLayoutDraft(row.json) ? row.updatedAt.toISOString() : "none";
}

/** `liveLayoutHash`: hash of every live section's order + visibility (what the old form editor's reorder changes). */
export function computeLiveLayoutHash(rows: { sectionKey: string; order: number; isVisible: boolean; publishedAt: Date | null; supersededAt: Date | null }[]): string {
  const live = rows.filter((r) => r.publishedAt !== null && r.supersededAt === null).map((r) => [r.sectionKey, r.order, r.isVisible] as const);
  live.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return createHash("sha1").update(JSON.stringify(live)).digest("hex").slice(0, 16);
}

function canon(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

function sameContent(a: SectionContent, b: SectionContent): boolean {
  return (
    a.headline === b.headline && a.subheadline === b.subheadline && a.body === b.body && a.imageUrl === b.imageUrl && a.imageAlt === b.imageAlt &&
    a.blockType === b.blockType && a.variant === b.variant && a.label === b.label && canon(a.style) === canon(b.style) && canon(a.deviceVisibility) === canon(b.deviceVisibility)
  );
}

const DYNAMIC_KEY_RE = /^[a-z0-9-]+-[a-z0-9]{8,}$/;
const GLOBAL_KEYS: readonly string[] = ["header", "footer"];
const SLOT_ORDER = ["main", "above-content", "below-content", "below-details"];
export const PAGE_REVISIONS_KEPT = 50;
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type PublishPageInput = {
  userId: string;
  /** sectionKey -> the draft's contentVersion the editor loaded ("none" = no draft). Global sections are keyed `global:<sectionKey>`. */
  expectedVersions: Record<string, string | number>;
  /** PageLayoutDraft version the editor loaded ("none" when the page had no draft layout). */
  draftLayoutVersion: string;
  /** Live order/visibility hash the editor loaded. */
  liveLayoutHash: string;
  includeGlobal: boolean;
  /** Idempotency-Key; the replay row is written in the SAME transaction as the publish. */
  idempotencyKey?: string;
  idempotencyRoute?: string;
  /** Benchmark only (scripts/module17/bench-publish-lock.mts): when given, DB-clock timestamps are read inside the transaction (right after the locks and right before the result) = +2 statements. */
  serverClockProbe?: { start?: Date; end?: Date };
};
export type PublishPageChange = { sectionKey: string; kind: "content" | "added" | "removed" | "layout"; scope?: "global" };
export type PublishWarning = { code: string; sectionKey?: string; message: string };
export type PublishPageResult =
  | { kind: "ok"; revisionId: string; changes: PublishPageChange[]; replayed: boolean; lockHeldMs: number; imageCandidates?: string[] }
  | { kind: "stale_edit"; sections: { sectionKey: string; expected: string | null; current: string }[]; layout: boolean }
  | { kind: "layout_conflict"; liveLayoutHash: string }
  | { kind: "hard_failure"; warnings: PublishWarning[] }
  | { kind: "key_reused" };

type Plan = {
  supersedeIds: string[];
  deleteIds: string[];
  promote: { id: string; order: number; visible: boolean; revisionOf: string }[];
  layoutUpdates: { id: string; order: number; visible: boolean }[];
  changes: PublishPageChange[];
  revisionIds: string[];
  order: [string, number, boolean][];
  warnings: PublishWarning[];
};

const tokenOf = (v: string | number | undefined): string | null => (v === undefined ? null : String(v));

function planPage(tenantId: string, pageKey: string, rows: SectionContent[], layout: LayoutJson | null, isGlobal: boolean): Plan {
  const plan: Plan = { supersedeIds: [], deleteIds: [], promote: [], layoutUpdates: [], changes: [], revisionIds: [], order: [], warnings: [] };
  const live = new Map<string, SectionContent>();
  const draft = new Map<string, SectionContent>();
  for (const r of rows) (r.publishedAt ? live : draft).set(r.sectionKey, r);
  const isCore = (k: string) => isGlobal || isCoreSection(pageKey as PageKey, k);
  const validKey = (k: string) => (isGlobal ? GLOBAL_KEYS.includes(k) : isCore(k) || DYNAMIC_KEY_RE.test(k));
  const keys = new Set([...live.keys(), ...draft.keys()].filter(validKey)); // rows with any other key are left untouched

  // Re-validation against the CURRENT tenant (17.17 s9.9) and the registry; any failure is a hard failure and nothing is published.
  const removed = new Set((layout?.removed ?? []).filter((k) => keys.has(k)));
  for (const k of removed) if (isCore(k)) plan.warnings.push({ code: "core_removed", sectionKey: k, message: "A built-in section can be hidden but never deleted." });
  for (const [k, d] of draft) {
    if (!keys.has(k) || removed.has(k)) continue;
    if (!isCore(k)) {
      const def = getBlockDefinition(d.blockType ?? live.get(k)?.blockType ?? "");
      if (!def || !def.allowedPages.includes(pageKey as PageKey) || !k.startsWith(`${def.type}-`)) plan.warnings.push({ code: "invalid_block", sectionKey: k, message: "This block type is not available on this page." });
    }
    const img = d.imageUrl;
    if (img && !(img.startsWith("/") && !img.startsWith("//")) && !isTenantImageUrl(img, tenantId)) plan.warnings.push({ code: "invalid_image", sectionKey: k, message: "The image is not one of this store's uploads." });
  }

  const alive = new Set([...keys].filter((k) => !removed.has(k)));
  const typeCount = new Map<string, number>();
  for (const k of alive) {
    if (isCore(k)) continue;
    const t = (draft.get(k) ?? live.get(k))?.blockType ?? "";
    typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
  }
  for (const [t, n] of typeCount) {
    const def = getBlockDefinition(t);
    if (def && n > def.maxPerPage) plan.warnings.push({ code: "max_per_page", message: `Only ${def.maxPerPage} "${def.type}" block(s) are allowed on a page.` });
  }
  if (plan.warnings.length) return plan;

  // ---- order: the existing order values are the slots; Home's fixed live-data positions (gaps) therefore never move (same idea as reorderSections).
  const cur = (k: string): number | undefined => live.get(k)?.order ?? (isCore(k) ? draft.get(k)?.order : undefined);
  const tie = (a: string, b: string) => {
    const ra = draft.get(a) ?? live.get(a)!;
    const rb = draft.get(b) ?? live.get(b)!;
    return ra.createdAt.getTime() - rb.createdAt.getTime() || (ra.id < rb.id ? -1 : 1);
  };
  const byCur = (a: string, b: string) => (cur(a) ?? Number.MAX_SAFE_INTEGER) - (cur(b) ?? Number.MAX_SAFE_INTEGER) || tie(a, b);
  const hasSlots = !!layout && Object.values(layout.slots).some((s) => s.length > 0);
  const hasNew = [...alive].some((k) => cur(k) === undefined);
  const finalOrder = new Map<string, number>();
  if (hasSlots || hasNew) {
    const seq: string[] = [];
    const seen = new Set<string>();
    if (hasSlots) {
      const names = [...SLOT_ORDER.filter((n) => n in layout!.slots), ...Object.keys(layout!.slots).filter((n) => !SLOT_ORDER.includes(n)).sort()];
      for (const n of names) for (const k of layout!.slots[n]) if (alive.has(k) && !seen.has(k)) { seen.add(k); seq.push(k); }
    }
    seq.push(...[...alive].filter((k) => !seen.has(k)).sort(byCur));
    const known = seq.map(cur).filter((v): v is number => v !== undefined);
    let next = Math.max(-1, ...[...alive].map((k) => Math.max(live.get(k)?.order ?? -1, draft.get(k)?.order ?? -1))) + 1;
    const pool = [...known];
    for (let i = known.length; i < seq.length; i++) pool.push(next++);
    pool.sort((a, b) => a - b);
    for (let i = 1; i < pool.length; i++) if (pool[i] <= pool[i - 1]) pool[i] = pool[i - 1] + 1;
    seq.forEach((k, i) => finalOrder.set(k, pool[i]));
  } else {
    for (const k of alive) finalOrder.set(k, cur(k)!);
  }
  const hidden = new Set(layout?.hidden ?? []);
  const visibleOf = (k: string) => (layout && !isGlobal ? !hidden.has(k) : (live.get(k) ?? draft.get(k)!).isVisible);

  const sorted = [...alive].sort((a, b) => finalOrder.get(a)! - finalOrder.get(b)!);
  for (const k of sorted) {
    const l = live.get(k);
    const d = draft.get(k);
    const order = finalOrder.get(k)!;
    const visible = visibleOf(k);
    plan.order.push([k, order, visible]);
    const moved = !l || l.order !== order || l.isVisible !== visible;
    if (d && l && sameContent(d, l)) {
      plan.deleteIds.push(d.id);
      if (moved) { plan.layoutUpdates.push({ id: l.id, order, visible }); plan.changes.push({ sectionKey: k, kind: "layout" }); }
      plan.revisionIds.push(l.id);
    } else if (d) {
      if (l) plan.supersedeIds.push(l.id);
      plan.promote.push({ id: d.id, order, visible, revisionOf: l?.id ?? d.revisionOf ?? "" });
      plan.changes.push({ sectionKey: k, kind: l ? "content" : "added" });
      plan.revisionIds.push(d.id);
    } else if (l) {
      if (moved) { plan.layoutUpdates.push({ id: l.id, order, visible }); plan.changes.push({ sectionKey: k, kind: "layout" }); }
      plan.revisionIds.push(l.id);
    }
  }
  for (const k of removed) {
    const l = live.get(k);
    const d = draft.get(k);
    if (l) { plan.supersedeIds.push(l.id); plan.changes.push({ sectionKey: k, kind: "removed" }); }
    if (d) plan.deleteIds.push(d.id);
  }
  return plan;
}

/**
 * Gap 3: every PageRevision records the page's named slots (the storefront reads owner-added block placement from the LATEST revision). When the draft layout carried
 * slots they are recorded as-is; otherwise (a content-only publish) the previous revision's placement is carried over for the blocks still alive, and any block with no
 * recorded placement goes to the page's first slot. Order inside a slot follows the published order.
 */
async function recordedSlots(tx: Tx, tenantId: string, pageKey: PageKey, draftLayout: LayoutJson | null, order: [string, number, boolean][]): Promise<Record<string, string[]>> {
  if (draftLayout && Object.values(draftLayout.slots).some((s) => s.length > 0)) return draftLayout.slots;
  const names = getPageSlots(pageKey);
  const prev = await tx.pageRevision.findFirst({ where: { tenantId, pageKey }, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], select: { layoutJson: true } });
  const before = prev && isObj(prev.layoutJson) ? parseLayoutDraft({ slots: prev.layoutJson.slots ?? {} }) : null;
  const memb = new Map<string, string>();
  if (before) for (const [n, keys] of Object.entries(before.slots)) for (const k of keys) if (names.includes(n)) memb.set(k, n);
  const out: Record<string, string[]> = {};
  for (const [k] of [...order].sort((a, b) => a[1] - b[1])) (out[memb.get(k) ?? names[0]] ??= []).push(k);
  return out;
}

const NOW_SQL = Prisma.sql`timezone('UTC', clock_timestamp())`;

async function applyPlan(tx: Tx, tenantId: string, plan: Plan): Promise<void> {
  // Constant statement count regardless of page size: never one write per block. Supersede BEFORE promote (partial unique "one live row per section").
  if (plan.supersedeIds.length) {
    const n = await tx.$executeRaw`UPDATE "SectionContent" SET "supersededAt" = ${NOW_SQL}, "updatedAt" = ${NOW_SQL} WHERE "tenantId" = ${tenantId} AND "id" = ANY(${plan.supersedeIds}::text[]) AND "supersededAt" IS NULL`;
    if (n !== plan.supersedeIds.length) throw new Error("publish_page_conflict");
  }
  if (plan.deleteIds.length) {
    await tx.$executeRaw`DELETE FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "id" = ANY(${plan.deleteIds}::text[]) AND "publishedAt" IS NULL`;
  }
  if (plan.promote.length) {
    const ids = plan.promote.map((p) => p.id);
    const ord = plan.promote.map((p) => p.order);
    const vis = plan.promote.map((p) => p.visible);
    const rev = plan.promote.map((p) => p.revisionOf);
    const n = await tx.$executeRaw`UPDATE "SectionContent" s SET "publishedAt" = ${NOW_SQL}, "updatedAt" = ${NOW_SQL}, "order" = v.ord, "isVisible" = v.vis, "revisionOf" = NULLIF(v.rev, '') FROM unnest(${ids}::text[], ${ord}::int[], ${vis}::boolean[], ${rev}::text[]) AS v(id, ord, vis, rev) WHERE s."id" = v.id AND s."tenantId" = ${tenantId} AND s."publishedAt" IS NULL`;
    if (n !== plan.promote.length) throw new Error("publish_page_conflict");
  }
  if (plan.layoutUpdates.length) {
    const ids = plan.layoutUpdates.map((p) => p.id);
    const ord = plan.layoutUpdates.map((p) => p.order);
    const vis = plan.layoutUpdates.map((p) => p.visible);
    await tx.$executeRaw`UPDATE "SectionContent" s SET "updatedAt" = ${NOW_SQL}, "order" = v.ord, "isVisible" = v.vis FROM unnest(${ids}::text[], ${ord}::int[], ${vis}::boolean[]) AS v(id, ord, vis) WHERE s."id" = v.id AND s."tenantId" = ${tenantId}`;
  }
}

const SECTION_LOCK = (tx: Tx, tenantId: string, pageKey: string) =>
  tx.$queryRaw`SELECT "id" FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} AND "locale" = ${CMS_LOCALE} AND "supersededAt" IS NULL ORDER BY "sectionKey", "publishedAt" ASC NULLS LAST FOR UPDATE`;

/**
 * Publishes every pending draft of `pageKey` (and, with includeGlobal, of the global header/footer) PLUS the draft layout (order, visibility, deletions) in ONE
 * transaction. All-or-nothing: a stale section, a layout conflict or an invalid block publishes NOTHING. Statuses: stale_edit (checked first), layout_conflict, hard_failure.
 * Writes one PageRevision (history/restore source), prunes to the latest 50, resets the page's draft layout and records the idempotency replay row.
 */
export async function publishPage(tenantId: string, pageKey: PageKey, rawInput: PublishPageInput): Promise<PublishPageResult> {
  // 17.10 10.4: publishing the global page itself (the "Header & footer" entry) IS the global publish; "also include global" is then meaningless.
  const primaryIsGlobal = (pageKey as string) === GLOBAL_PAGE_KEY;
  const input: PublishPageInput = primaryIsGlobal && rawInput.includeGlobal ? { ...rawInput, includeGlobal: false } : rawInput;
  const result = await withTenantContext(tenantId, async (tx): Promise<PublishPageResult> => {
    // (1) layout rows, page first then global; (1b) advisory lock; (2) the SectionContent locking query.
    const lay = await lockPageLayoutWithAdvisory(tx, tenantId, pageKey);
    if (input.includeGlobal) await lockPageLayout(tx, tenantId, GLOBAL_PAGE_KEY);
    const t0 = Date.now();
    await SECTION_LOCK(tx, tenantId, pageKey);
    if (input.includeGlobal) await SECTION_LOCK(tx, tenantId, GLOBAL_PAGE_KEY);
    if (input.serverClockProbe) input.serverClockProbe.start = (await tx.$queryRaw<{ t: Date }[]>`SELECT timezone('UTC', clock_timestamp()) AS t`)[0].t;

    // Idempotent replay (the row is written in this same transaction, so a committed row means the publish committed).
    const route = input.idempotencyRoute ?? "publish-page";
    if (input.idempotencyKey) {
      await tx.editorIdempotency.deleteMany({ where: { tenantId, userId: input.userId, key: input.idempotencyKey, route, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } } });
      const prior = await tx.editorIdempotency.findFirst({ where: { tenantId, userId: input.userId, key: input.idempotencyKey, route } });
      if (prior) {
        const revisionId = isObj(prior.responseJson) && typeof prior.responseJson.revisionId === "string" ? prior.responseJson.revisionId : null;
        if (prior.status !== 200 || !revisionId) {
          await tx.editorIdempotency.delete({ where: { id: prior.id } }); // an unfinished marker can never block a retry
        } else {
          const rev = await tx.pageRevision.findFirst({ where: { id: revisionId, tenantId }, select: { pageKey: true, summaryJson: true } });
          if (rev && rev.pageKey !== pageKey) return { kind: "key_reused" };
          const changes = rev && isObj(rev.summaryJson) && Array.isArray(rev.summaryJson.changes) ? (rev.summaryJson.changes as PublishPageChange[]) : [];
          return { kind: "ok", revisionId, changes, replayed: true, lockHeldMs: 0 };
        }
      }
    }

    const pageRows = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null } });
    const globalRows = input.includeGlobal ? await tx.sectionContent.findMany({ where: { tenantId, pageKey: GLOBAL_PAGE_KEY, locale: CMS_LOCALE, supersededAt: null } }) : [];

    // stale_edit FIRST: every pending draft must be one the editor saw (contentVersion token), and every token must still match.
    const stale: { sectionKey: string; expected: string | null; current: string }[] = [];
    const checkStale = (rows: SectionContent[], prefix: string) => {
      const drafts = new Map(rows.filter((r) => r.publishedAt === null).map((r) => [r.sectionKey, r]));
      const names = new Set([...drafts.keys(), ...Object.keys(input.expectedVersions).filter((k) => (prefix ? k.startsWith(prefix) : !k.startsWith(`${GLOBAL_PAGE_KEY}:`))).map((k) => k.slice(prefix.length))]);
      for (const name of names) {
        const expected = tokenOf(input.expectedVersions[prefix + name]);
        const d = drafts.get(name);
        const current = d ? String(d.contentVersion) : "none";
        if (expected !== current) stale.push({ sectionKey: prefix + name, expected, current });
      }
    };
    checkStale(pageRows, "");
    if (input.includeGlobal) checkStale(globalRows, `${GLOBAL_PAGE_KEY}:`);
    const layoutStale = input.draftLayoutVersion !== layoutVersionOf(lay);
    if (stale.length || layoutStale) return { kind: "stale_edit", sections: stale, layout: layoutStale };

    const hash = computeLiveLayoutHash(pageRows);
    if (hash !== input.liveLayoutHash) return { kind: "layout_conflict", liveLayoutHash: hash };

    const pagePlan = planPage(tenantId, pageKey, pageRows, primaryIsGlobal ? null : parseLayoutDraft(lay.json), primaryIsGlobal);
    const globalPlan = input.includeGlobal ? planPage(tenantId, GLOBAL_PAGE_KEY, globalRows, null, true) : null;
    const warnings = [...pagePlan.warnings, ...(globalPlan?.warnings ?? [])];
    if (warnings.length) return { kind: "hard_failure", warnings };

    await applyPlan(tx, tenantId, pagePlan);
    if (globalPlan) await applyPlan(tx, tenantId, globalPlan);

    const changes: PublishPageChange[] = [...pagePlan.changes, ...(globalPlan?.changes ?? []).map((c) => ({ ...c, scope: "global" as const }))];
    const draftLayout = parseLayoutDraft(lay.json);
    const revision = await tx.pageRevision.create({
      data: {
        tenantId,
        pageKey,
        publishedBy: input.userId,
        layoutJson: { order: pagePlan.order, slots: await recordedSlots(tx, tenantId, pageKey, draftLayout, pagePlan.order), hidden: draftLayout?.hidden ?? [], removed: draftLayout?.removed ?? [] },
        sectionRevisionIds: pagePlan.revisionIds,
        summaryJson: { changes, includeGlobal: input.includeGlobal },
      },
      select: { id: true },
    });
    if (globalPlan && (globalPlan.changes.length > 0 || globalPlan.revisionIds.length > 0)) {
      // The global header / footer get their own history row (so "Header & footer" history lists a publish that was done together with another page).
      await tx.pageRevision.create({
        data: { tenantId, pageKey: GLOBAL_PAGE_KEY, publishedBy: input.userId, layoutJson: { order: globalPlan.order, slots: {}, hidden: [], removed: [] }, sectionRevisionIds: globalPlan.revisionIds, summaryJson: { changes: globalPlan.changes, includeGlobal: false, via: pageKey } },
        select: { id: true },
      });
      await tx.$executeRaw`DELETE FROM "PageRevision" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${GLOBAL_PAGE_KEY} AND "id" IN (SELECT "id" FROM "PageRevision" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${GLOBAL_PAGE_KEY} ORDER BY "publishedAt" DESC, "id" DESC OFFSET ${PAGE_REVISIONS_KEPT})`;
    }
    // keep only the latest 50 revisions of the page (cheap: uses the (tenantId, pageKey, publishedAt DESC) index)
    // the draft layout is consumed: reset it (and bump its version so a stale tab is told). Prune + reset share ONE round trip.
    await tx.$executeRaw`WITH pruned AS (DELETE FROM "PageRevision" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} AND "id" IN (SELECT "id" FROM "PageRevision" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} ORDER BY "publishedAt" DESC, "id" DESC OFFSET ${PAGE_REVISIONS_KEPT}) RETURNING 1) UPDATE "PageLayoutDraft" SET "json" = '{}'::jsonb, "updatedAt" = ${NOW_SQL} WHERE "tenantId" = ${tenantId} AND "pageKey" = ANY(${input.includeGlobal ? [pageKey, GLOBAL_PAGE_KEY] : [pageKey]}::text[])`;
    if (input.idempotencyKey) {
      await tx.editorIdempotency.create({ data: { tenantId, userId: input.userId, key: input.idempotencyKey, route, status: 200, responseJson: { revisionId: revision.id } } });
    }
    // Images the publish stopped using: superseded live rows and discarded drafts (released AFTER commit, only when nothing else references them).
    const gone = new Set([...pagePlan.supersedeIds, ...pagePlan.deleteIds, ...(globalPlan ? [...globalPlan.supersedeIds, ...globalPlan.deleteIds] : [])]);
    const imageCandidates = [...new Set([...pageRows, ...globalRows].filter((r) => gone.has(r.id) && r.imageUrl).map((r) => r.imageUrl as string))];
    if (input.serverClockProbe) input.serverClockProbe.end = (await tx.$queryRaw<{ t: Date }[]>`SELECT timezone('UTC', clock_timestamp()) AS t`)[0].t;
    return { kind: "ok", revisionId: revision.id, changes, replayed: false, lockHeldMs: Date.now() - t0, imageCandidates };
  });
  if (result.kind === "ok" && !result.replayed) {
    invalidatePageContentCache(tenantId, input.includeGlobal ? [pageKey, GLOBAL_PAGE_KEY] : [pageKey], [storefrontChromeCacheTag(tenantId)]);
    if (result.imageCandidates?.length) {
      const { releaseUnreferencedAssets } = await import("./media-service");
      await releaseUnreferencedAssets(tenantId, result.imageCandidates).catch(() => undefined);
    }
  }
  return result;
}

// =============================================================================================================================
// Module 17.6 - page-save / applyLayoutDraft (17.17 s5, s9.4, s9.7-9.9, s10.2).
//
// ONE transaction per call, DRAFT-ONLY: never touches a live row, writes NO audit row (autosave), never purges images (deferPurge) and does not revalidate any cache tag.
// Lock order is exactly publishPage's: (1) PageLayoutDraft FOR UPDATE + (1b) advisory lock (serialises new-block `order = max+1` and first saves), (2) the SectionContent lock query.
// Validation is all-or-nothing: every check runs before the first write, so a rejected request changes nothing.

export const PAGE_LAYOUT_MAX_BYTES = 32 * 1024;
export const PAGE_SAVE_MAX_ADDED = 20;
export const PAGE_MAX_BLOCKS = 60;
export const PAGE_SAVE_MAX_SECTIONS = 60;
export const IDEMPOTENCY_RESPONSE_MAX_BYTES = 8 * 1024;
export const BLOCK_KEY_RE = /^[a-z0-9-]{1,64}$/;

/** Named layout slots per page (17.17 s2.7): Home/About use `main`; the other pages above/below their functional content. */
export function getPageSlots(pageKey: PageKey): readonly string[] {
  if ((pageKey as string) === GLOBAL_PAGE_KEY) return ["main"]; // 17.10 10.4: header + footer are one fixed pair (no slots are ever saved for them)
  return pageKey === "home" || pageKey === "about" ? ["main"] : ["above-content", "below-content"];
}

export type PageSaveLayoutInput = {
  slots: Record<string, string[]>;
  hidden: string[];
  removed: string[];
  /** New blocks: client-generated key `<type>-<8+ base36>`; `duplicateOf` copies content/style/variant from an existing block of the same type. */
  added: { key: string; type: string; duplicateOf?: string }[];
  /** draftLayoutVersion the editor loaded ("none" when the page had no draft layout). */
  expectedVersion: string;
};
export type PageSaveInput = {
  userId: string;
  /** sectionKey -> form values (the shape parseSectionInput accepts) + the draft contentVersion the editor loaded ("none" = no draft yet). */
  sections: Record<string, { values: unknown; expectedVersion: string | number }>;
  layout?: PageSaveLayoutInput;
  iconNames: readonly string[];
  /** Optional Idempotency-Key (route `page-save`): makes an add-block retry replay the stored response instead of key_taken. */
  idempotencyKey?: string;
};
export type PageSaveRejection = { kind: "rejected"; status: 400 | 413; code: string; message: string; fields?: Record<string, string> };
export type PageSaveResult =
  | { kind: "ok"; versions: Record<string, string>; draftLayoutVersion: string; replayed: boolean }
  | { kind: "stale_edit"; sections: { sectionKey: string; expected: string | null; current: string }[]; layout: boolean }
  | { kind: "key_taken"; keys: string[] }
  | { kind: "key_reused" }
  | PageSaveRejection;

const reject = (status: 400 | 413, code: string, message: string, fields?: Record<string, string>): PageSaveRejection => ({ kind: "rejected", status, code, message, ...(fields ? { fields } : {}) });

function sectionSpecFor(pageKey: PageKey, key: string, type: string | null): SectionSpec | null {
  const core = SECTION_INVENTORY[pageKey].find((s) => s.key === key);
  if (core) return core;
  const def = type ? getBlockDefinition(type) : undefined;
  if (!def || def.core) return null;
  const hasFields = def.fields.bodyFields.length > 0 || def.fields.lists.length > 0;
  return { key, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? (hasFields ? "json" : "text"), hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists };
}

const blockKeyOk = (key: string, type: string) => key.length <= 64 && new RegExp(`^${type.replace(/[^a-z0-9-]/g, "")}-[a-z0-9]{8,}$`).test(key);

export async function applyLayoutDraft(tenantId: string, pageKey: PageKey, input: PageSaveInput): Promise<PageSaveResult> {
  return withTenantContext(tenantId, async (tx): Promise<PageSaveResult> => {
    const lay = await lockPageLayoutWithAdvisory(tx, tenantId, pageKey);
    await SECTION_LOCK(tx, tenantId, pageKey);

    // Idempotent replay (add-block retry): the row is written in the SAME transaction as the save.
    const route = "page-save";
    if (input.idempotencyKey) {
      await tx.editorIdempotency.deleteMany({ where: { tenantId, userId: input.userId, key: input.idempotencyKey, route, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } } });
      const prior = await tx.editorIdempotency.findFirst({ where: { tenantId, userId: input.userId, key: input.idempotencyKey, route } });
      if (prior) {
        const r = prior.responseJson;
        if (prior.status === 200 && isObj(r) && isObj(r.versions) && typeof r.draftLayoutVersion === "string" && r.pageKey === pageKey) {
          return { kind: "ok", versions: r.versions as Record<string, string>, draftLayoutVersion: r.draftLayoutVersion, replayed: true };
        }
        if (prior.status === 200) return { kind: "key_reused" };
        await tx.editorIdempotency.delete({ where: { id: prior.id } });
      }
    }

    const rows = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null } });
    const drafts = new Map<string, SectionContent>();
    const lives = new Map<string, SectionContent>();
    for (const r of rows) (r.publishedAt ? lives : drafts).set(r.sectionKey, r);
    // 17.10 10.4: the global header / footer cannot be rearranged, hidden, removed or extended with blocks; an EMPTY layout is accepted and ignored.
    if ((pageKey as string) === GLOBAL_PAGE_KEY && input.layout) {
      const l = input.layout;
      if (l.added.length || l.removed.length || l.hidden.length || Object.values(l.slots).some((x) => x.length)) return reject(400, "locked_region", "The header and footer cannot be rearranged, hidden or removed.");
    }
    const layout = (pageKey as string) === GLOBAL_PAGE_KEY ? undefined : input.layout;

    // ---- stale_edit FIRST (sections, then the layout token); nothing is validated or written against a stale view.
    const stale: { sectionKey: string; expected: string | null; current: string }[] = [];
    for (const [key, s] of Object.entries(input.sections)) {
      const d = drafts.get(key);
      const current = d ? String(d.contentVersion) : "none";
      const expected = tokenOf(s.expectedVersion);
      if (expected !== current) stale.push({ sectionKey: key, expected, current });
    }
    const layoutStale = !!layout && layout.expectedVersion !== layoutVersionOf(lay);
    if (stale.length || layoutStale) return { kind: "stale_edit", sections: stale, layout: layoutStale };

    // ---- universe of block keys of this page
    const typeOf = (k: string): string | null => (drafts.get(k) ?? lives.get(k))?.blockType ?? null;
    const coreKeys = new Set(SECTION_INVENTORY[pageKey].map((s) => s.key));
    const dynamic = new Set<string>();
    for (const k of new Set([...drafts.keys(), ...lives.keys()])) {
      if (coreKeys.has(k)) continue;
      const t = typeOf(k);
      const def = t ? getBlockDefinition(t) : undefined;
      if (def && !def.core && def.allowedPages.includes(pageKey) && blockKeyOk(k, def.type)) dynamic.add(k);
    }

    // ---- added blocks
    const added = layout?.added ?? [];
    if (added.length > PAGE_SAVE_MAX_ADDED) return reject(400, "cap_exceeded", `At most ${PAGE_SAVE_MAX_ADDED} blocks can be added in one save.`);
    const addedTypes = new Map<string, string>();
    for (const a of added) {
      if (addedTypes.has(a.key)) return reject(400, "validation", "Duplicate block key in this request.", { [`layout.added.${a.key}`]: "Duplicate key." });
      const def = getBlockDefinition(a.type);
      if (!def || def.core) return reject(400, "invalid_block", "Unknown or non-addable block type.", { [`layout.added.${a.key}`]: "Unknown block type." });
      if (KIND_C_PAGE_KEYS.includes(pageKey)) return reject(400, "locked_region", "Blocks cannot be added to a functional page.");
      if (!def.allowedPages.includes(pageKey)) return reject(400, "invalid_block", `"${def.label}" is not available on this page.`, { [`layout.added.${a.key}`]: "Not allowed on this page." });
      if (!blockKeyOk(a.key, def.type)) return reject(400, "validation", "Invalid block key.", { [`layout.added.${a.key}`]: `Must look like ${def.type}-<8+ letters/digits>.` });
      if (a.duplicateOf !== undefined) {
        if (!dynamic.has(a.duplicateOf) || typeOf(a.duplicateOf) !== def.type || def.maxPerPage <= 1) return reject(400, "invalid_block", "That block cannot be duplicated.", { [`layout.added.${a.key}`]: "Invalid duplicate source." });
      }
      addedTypes.set(a.key, def.type);
    }
    if (added.length) {
      // "exists or was ever used": ANY SectionContent row (live, draft or history) of this tenant, under any page.
      const used = await tx.sectionContent.findMany({ where: { tenantId, sectionKey: { in: added.map((a) => a.key) } }, select: { sectionKey: true }, distinct: ["sectionKey"] });
      if (used.length) return { kind: "key_taken", keys: used.map((u) => u.sectionKey) };
    }

    const universe = new Set<string>([...coreKeys, ...dynamic, ...addedTypes.keys()]);

    // ---- removed / hidden / slots
    const removed = new Set(layout?.removed ?? []);
    if (removed.size !== (layout?.removed ?? []).length) return reject(400, "validation", "Duplicate key in removed.");
    for (const k of removed) {
      if (!universe.has(k) || addedTypes.has(k)) return reject(400, "validation", "Unknown block in removed.", { [`layout.removed.${k}`]: "Unknown block." });
      if (coreKeys.has(k)) return reject(400, "core_not_deletable", "A built-in section can be hidden but never deleted.", { [`layout.removed.${k}`]: "Built-in section." });
      const def = getBlockDefinition(typeOf(k) ?? "");
      if (!def || def.locked) return reject(400, "locked_region", "This block is part of a locked region.", { [`layout.removed.${k}`]: "Locked." });
      if (!def.removable) return reject(400, "core_not_deletable", "This block cannot be deleted.", { [`layout.removed.${k}`]: "Not removable." });
    }
    const alive = new Set([...universe].filter((k) => !removed.has(k)));
    if (layout) {
      for (const k of layout.hidden) if (!alive.has(k)) return reject(400, "validation", "Unknown block in hidden.", { [`layout.hidden.${k}`]: "Unknown block." });
      const slotNames = getPageSlots(pageKey);
      const seen = new Set<string>();
      for (const [slot, keys] of Object.entries(layout.slots)) {
        if (!slotNames.includes(slot)) return reject(400, "validation", "Unknown slot for this page.", { [`layout.slots.${slot}`]: "Unknown slot." });
        for (const k of keys) {
          if (!alive.has(k)) return reject(400, "validation", "Unknown, removed or foreign block in slots.", { [`layout.slots.${slot}`]: `Unknown block "${k}".` });
          if (seen.has(k)) return reject(400, "validation", "A block appears twice in the layout.", { [`layout.slots.${slot}`]: `Duplicate block "${k}".` });
          seen.add(k);
        }
      }
      if (seen.size > 0 && seen.size !== alive.size) {
        return reject(400, "validation", "Every existing block must appear exactly once.", { "layout.slots": `Missing: ${[...alive].filter((k) => !seen.has(k)).slice(0, 5).join(", ")}` });
      }
      if (Buffer.byteLength(JSON.stringify({ slots: layout.slots, hidden: layout.hidden, removed: layout.removed })) > PAGE_LAYOUT_MAX_BYTES) return reject(413, "payload_too_large", "The page layout is too large.");
    }
    // ---- caps
    if (alive.size > PAGE_MAX_BLOCKS) return reject(400, "cap_exceeded", `A page can hold at most ${PAGE_MAX_BLOCKS} blocks.`);
    const perType = new Map<string, number>();
    for (const k of alive) if (!coreKeys.has(k)) {
      const t = addedTypes.get(k) ?? typeOf(k) ?? "";
      perType.set(t, (perType.get(t) ?? 0) + 1);
    }
    for (const [t, n] of perType) {
      const def = getBlockDefinition(t);
      if (def && n > def.maxPerPage) return reject(400, "cap_exceeded", `Only ${def.maxPerPage} "${def.label}" block(s) are allowed on a page.`);
    }

    // ---- section values (parsed with the single authoritative validator; blockType is server-owned and never taken from the client)
    const parsedByKey = new Map<string, DraftContent>();
    const errs: Record<string, string> = {};
    for (const [key, s] of Object.entries(input.sections)) {
      if (!alive.has(key)) return reject(400, "validation", "Unknown, removed or foreign section.", { [`sections.${key}`]: "Unknown section." });
      const spec = sectionSpecFor(pageKey, key, addedTypes.get(key) ?? typeOf(key));
      if (!spec) return reject(400, "validation", "Unknown section.", { [`sections.${key}`]: "Unknown section." });
      const raw = isObj(s.values) ? { ...s.values } : s.values;
      if (isObj(raw)) delete raw.blockType;
      // 17.5 gap: `values.imageAsset = {assetId}` (a Library pick) is resolved HERE, inside the tenant context, to the asset's URL. Only this tenant's own
      // cms-folder uploads qualify (another tenant's id, a products/categories asset or an unknown id are a field-level 400). It wins over a sent `imageUrl`.
      if (isObj(raw) && raw.imageAsset !== undefined) {
        const ref = raw.imageAsset;
        delete raw.imageAsset;
        const id = isObj(ref) && Object.keys(ref).length === 1 && typeof ref.assetId === "string" && ref.assetId.length > 0 && ref.assetId.length <= 64 ? ref.assetId : null;
        const asset = id ? await tx.uploadedAsset.findFirst({ where: { id, tenantId }, select: { url: true } }) : null;
        if (!asset || cloudinaryFolderOf(asset.url, tenantId) !== "cms") {
          errs[`sections.${key}.imageAsset`] = "Pick an image from this store's library.";
          continue;
        }
        raw.imageUrl = asset.url;
      }
      const p = parseSectionInput(spec, raw, input.iconNames, tenantId);
      if (!p.ok) {
        for (const [f, m] of Object.entries(p.errors)) errs[`sections.${key}.${f}`] = m;
        continue;
      }
      parsedByKey.set(key, {
        headline: p.headline, subheadline: p.subheadline, body: p.body, imageUrl: p.imageUrl, imageAlt: p.imageAlt,
        ...(p.variant !== undefined ? { variant: p.variant } : {}),
        ...(p.label !== undefined ? { label: p.label } : {}),
        ...(p.style !== undefined ? { style: p.style } : {}),
        ...(p.deviceVisibility !== undefined ? { deviceVisibility: p.deviceVisibility } : {}),
      });
    }
    if (Object.keys(errs).length) return reject(400, "validation", "Some fields are invalid.", errs);

    // =========================== all checks passed: WRITE ===========================
    let nextOrder = Math.max(-1, ...rows.map((r) => r.order)) + 1;
    for (const a of added) {
      const src = a.duplicateOf ? (drafts.get(a.duplicateOf) ?? lives.get(a.duplicateOf)) : undefined;
      const row = await tx.sectionContent.create({
        data: {
          tenantId, pageKey, sectionKey: a.key, locale: CMS_LOCALE, blockType: a.type, order: nextOrder++, isVisible: true, publishedAt: null, contentVersion: 0,
          ...(src ? { headline: src.headline, subheadline: src.subheadline, body: src.body, imageUrl: src.imageUrl, imageAlt: src.imageAlt, variant: src.variant, label: src.label, ...(src.style != null ? { style: src.style as Prisma.InputJsonValue } : {}), ...(src.deviceVisibility != null ? { deviceVisibility: src.deviceVisibility as Prisma.InputJsonValue } : {}) } : {}),
        },
      });
      drafts.set(a.key, row);
    }
    for (const [key, content] of parsedByKey) {
      const saved = await upsertDraft(tx, tenantId, pageKey, key, content, lives.get(key)?.id ?? null);
      drafts.set(key, saved);
    }
    // 17.17 s9.9: re-validate every stored draft URL against the CURRENT tenant; an invalid one is dropped (never published).
    for (const [key, d] of drafts) {
      const img = d.imageUrl;
      if (!img || !alive.has(key) || (img.startsWith("/") && !img.startsWith("//")) || isTenantImageUrl(img, tenantId)) continue;
      const fixed = await tx.sectionContent.update({ where: { id: d.id }, data: { imageUrl: null, imageAlt: null, contentVersion: { increment: 1 } } });
      drafts.set(key, fixed);
    }
    let draftLayoutVersion = layoutVersionOf(lay);
    if (layout) {
      const json = JSON.stringify({ slots: layout.slots, hidden: layout.hidden, removed: layout.removed });
      const upd = await tx.$queryRaw<{ updatedAt: Date }[]>`UPDATE "PageLayoutDraft" SET "json" = ${json}::jsonb, "updatedAt" = GREATEST(${NOW_SQL}, "updatedAt" + interval '1 millisecond') WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} RETURNING "updatedAt"`;
      draftLayoutVersion = upd[0].updatedAt.toISOString();
    }
    const versions: Record<string, string> = {};
    for (const [k, d] of drafts) if (d.publishedAt === null) versions[k] = String(d.contentVersion);
    if (input.idempotencyKey && added.length) {
      let resp: Prisma.InputJsonValue = { pageKey, versions, draftLayoutVersion };
      if (JSON.stringify(resp).length > IDEMPOTENCY_RESPONSE_MAX_BYTES) resp = { pageKey, versions: {}, draftLayoutVersion };
      await tx.editorIdempotency.create({ data: { tenantId, userId: input.userId, key: input.idempotencyKey, route, status: 200, responseJson: resp } });
    }
    return { kind: "ok", versions, draftLayoutVersion, replayed: false };
  });
}

// =============================================================================================================================
// Module 17.9 server side - discard, page history, restore-as-draft, what-changed diff, history compaction (17.17 s5, s9.4, s9.8, s9.9, s10).
//
// Every writer below takes the canonical lock order of publishPage: (1)+(1b) PageLayoutDraft row FOR UPDATE + advisory lock, (2) the SectionContent locking
// query. NONE of them ever writes a live row (discard/restore touch drafts and the draft layout only; compaction deletes only superseded history rows).
// Replay rows live in EditorIdempotency (routes `discard-page` / `restore-revision`), written in the SAME transaction; the response stored is bounded to <= 8 KB.

export const HISTORY_PAGE_SIZE = 50;
export const HISTORY_COMPACT_BATCH = 200;
export const DISCARD_UNDO_WINDOW_SECONDS = 30;
export const DISCARD_RELEASE_EVENT = "cms/page.discarded.v1";

const validImageUrl = (url: string, tenantId: string) => (url.startsWith("/") && !url.startsWith("//")) || isTenantImageUrl(url, tenantId);

/** `style.background.imageUrl` is the only URL a style may carry (17.17 s2.3). */
function styleImageUrl(style: unknown): string | null {
  return isObj(style) && isObj(style.background) && typeof style.background.imageUrl === "string" ? style.background.imageUrl : null;
}
function stripStyleImage(style: unknown): Prisma.InputJsonValue | null {
  if (style == null) return null;
  if (!isObj(style) || !isObj(style.background) || typeof style.background.imageUrl !== "string") return style as Prisma.InputJsonValue;
  const { imageUrl: _drop, ...bg } = style.background;
  void _drop;
  return { ...style, background: bg } as Prisma.InputJsonValue;
}
const imageUrlsOf = (rows: { imageUrl: string | null; style: unknown }[]): string[] => [...new Set(rows.flatMap((r) => [r.imageUrl, styleImageUrl(r.style)]).filter((u): u is string => !!u))];

/** Replay-row lookup shared by discard and restore. Returns the stored response, "reused" (key used for another page) or null (go ahead). */
async function idempotencyReplay(tx: Tx, tenantId: string, userId: string, key: string | undefined, route: string, pageKey: string): Promise<Record<string, unknown> | "reused" | null> {
  if (!key) return null;
  await tx.editorIdempotency.deleteMany({ where: { tenantId, userId, key, route, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } } });
  const prior = await tx.editorIdempotency.findFirst({ where: { tenantId, userId, key, route } });
  if (!prior) return null;
  const r = prior.responseJson;
  if (prior.status === 200 && isObj(r)) return r.pageKey === pageKey ? r : "reused";
  await tx.editorIdempotency.delete({ where: { id: prior.id } });
  return null;
}

// ---- discard ---------------------------------------------------------------------------------------------------------------
export type DroppedSection = {
  sectionKey: string;
  headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt: string | null;
  blockType: string | null; variant: string | null; label: string | null; style: unknown; deviceVisibility: unknown;
  order: number; isVisible: boolean; hadLive: boolean;
};
export type DiscardPageResult =
  | { kind: "ok"; replayed: boolean; droppedCount: number; dropped: DroppedSection[]; layout: LayoutJson | null; draftLayoutVersion: string; releaseCandidates: string[] }
  | { kind: "key_reused" };

/**
 * Deletes every draft row and the draft layout of `pageKey` (PageLayoutDraft reset to the `{}` placeholder, version bumped). Live rows are never touched.
 * Returns the dropped drafts' content so the client can offer its 30 s undo (re-saving them through page-save). Images the drafts used are NOT released here:
 * the route schedules `scheduleDiscardedImageRelease` which releases the now-unreferenced ones AFTER the undo window (the daily asset sweep is the backstop).
 */
export async function discardPage(tenantId: string, pageKey: PageKey, input: { userId: string; idempotencyKey?: string }): Promise<DiscardPageResult> {
  return withTenantContext(tenantId, async (tx): Promise<DiscardPageResult> => {
    const lay = await lockPageLayoutWithAdvisory(tx, tenantId, pageKey);
    await SECTION_LOCK(tx, tenantId, pageKey);
    const prior = await idempotencyReplay(tx, tenantId, input.userId, input.idempotencyKey, "discard-page", pageKey);
    if (prior === "reused") return { kind: "key_reused" };
    if (prior) {
      const n = typeof prior.dropped === "number" ? prior.dropped : 0;
      return { kind: "ok", replayed: true, droppedCount: n, dropped: [], layout: null, draftLayoutVersion: typeof prior.draftLayoutVersion === "string" ? prior.draftLayoutVersion : "none", releaseCandidates: [] };
    }
    const rows = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null } });
    const drafts = rows.filter((r) => r.publishedAt === null);
    const liveKeys = new Set(rows.filter((r) => r.publishedAt !== null).map((r) => r.sectionKey));
    const layout = parseLayoutDraft(lay.json);
    if (drafts.length) await tx.$executeRaw`DELETE FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "id" = ANY(${drafts.map((d) => d.id)}::text[]) AND "publishedAt" IS NULL`;
    let draftLayoutVersion = layoutVersionOf(lay);
    if (layout) {
      const upd = await tx.$queryRaw<{ updatedAt: Date }[]>`UPDATE "PageLayoutDraft" SET "json" = '{}'::jsonb, "updatedAt" = GREATEST(${NOW_SQL}, "updatedAt" + interval '1 millisecond') WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} RETURNING "updatedAt"`;
      void upd;
      draftLayoutVersion = "none";
    }
    if (input.idempotencyKey) {
      await tx.editorIdempotency.create({ data: { tenantId, userId: input.userId, key: input.idempotencyKey, route: "discard-page", status: 200, responseJson: { pageKey, dropped: drafts.length, draftLayoutVersion } } });
    }
    const dropped: DroppedSection[] = drafts.map((d) => ({
      sectionKey: d.sectionKey, headline: d.headline, subheadline: d.subheadline, body: d.body, imageUrl: d.imageUrl, imageAlt: d.imageAlt,
      blockType: d.blockType, variant: d.variant, label: d.label, style: d.style, deviceVisibility: d.deviceVisibility, order: d.order, isVisible: d.isVisible, hadLive: liveKeys.has(d.sectionKey),
    }));
    return { kind: "ok", replayed: false, droppedCount: drafts.length, dropped, layout, draftLayoutVersion, releaseCandidates: imageUrlsOf(drafts) };
  });
}

/**
 * Deferred image release for a discard: an Inngest event handled by `discardedImageRelease`, which sleeps past the 30 s undo window and then calls
 * releaseUnreferencedAssets (only URLs nothing references any more are released, so an undo that re-saved the drafts keeps its images). Best-effort: when the
 * event cannot be sent, nothing is lost - the daily asset sweep releases unreferenced assets older than 24 h anyway.
 */
export async function scheduleDiscardedImageRelease(tenantId: string, urls: string[]): Promise<boolean> {
  const list = urls.slice(0, 200);
  if (!list.length) return false;
  try {
    const { inngest } = await import("@/lib/inngest/client");
    await Promise.race([inngest.send({ name: DISCARD_RELEASE_EVENT, data: { tenantId, urls: list } }), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
    return true;
  } catch {
    return false;
  }
}

// ---- history ---------------------------------------------------------------------------------------------------------------
export type HistoryRevisionDTO = {
  id: string;
  publishedAt: string;
  publishedBy: { id: string; name: string | null };
  sectionCount: number;
  changes: PublishPageChange[];
  includeGlobal: boolean;
};
export type HistoryResult = { kind: "ok"; revisions: HistoryRevisionDTO[]; next: string | null } | { kind: "invalid_cursor" };

const CURSOR_RE = /^[A-Za-z0-9_-]{8,120}$/;
export function encodeHistoryCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString("base64url");
}
export function decodeHistoryCursor(c: string): { at: Date; id: string } | null {
  if (!CURSOR_RE.test(c)) return null;
  const [iso, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
  const at = new Date(iso ?? "");
  if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || Number.isNaN(at.getTime()) || at.toISOString() !== iso) return null;
  return { at, id };
}

export async function listPageHistory(tenantId: string, pageKey: PageKey, cursor: string | null, pageSize: number = HISTORY_PAGE_SIZE): Promise<HistoryResult> {
  const size = Math.min(Math.max(1, Math.floor(pageSize)), HISTORY_PAGE_SIZE);
  const c = cursor ? decodeHistoryCursor(cursor) : null;
  if (cursor && !c) return { kind: "invalid_cursor" };
  return withTenantContext(tenantId, async (tx): Promise<HistoryResult> => {
    const rows = await tx.pageRevision.findMany({
      where: { tenantId, pageKey, ...(c ? { OR: [{ publishedAt: { lt: c.at } }, { publishedAt: c.at, id: { lt: c.id } }] } : {}) },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      take: size + 1,
    });
    const page = rows.slice(0, size);
    const ids = [...new Set(page.map((r) => r.publishedBy))];
    const users = ids.length ? await tx.user.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(users.map((u) => [u.id, u.name]));
    const revisions = page.map((r): HistoryRevisionDTO => ({
      id: r.id,
      publishedAt: r.publishedAt.toISOString(),
      publishedBy: { id: r.publishedBy, name: names.get(r.publishedBy) ?? null },
      sectionCount: r.sectionRevisionIds.length,
      changes: isObj(r.summaryJson) && Array.isArray(r.summaryJson.changes) ? (r.summaryJson.changes as PublishPageChange[]).slice(0, 100) : [],
      includeGlobal: isObj(r.summaryJson) && r.summaryJson.includeGlobal === true,
    }));
    const last = page[page.length - 1];
    return { kind: "ok", revisions, next: rows.length > size && last ? encodeHistoryCursor(last.publishedAt, last.id) : null };
  });
}

// ---- restore ---------------------------------------------------------------------------------------------------------------
export type RestoreRevisionResult =
  | { kind: "ok"; replayed: boolean; versions: Record<string, string>; draftLayoutVersion: string; restored: string[]; dropped: { invalidImages: string[]; invalidBlocks: string[]; missing: number }; releaseCandidates: string[] }
  | { kind: "revision_not_found" }
  | { kind: "drafts_exist" }
  | { kind: "key_reused" };

const CONTENT_FIELDS = ["headline", "subheadline", "body", "imageUrl", "imageAlt", "variant", "label"] as const;

/**
 * Rebuilds the page's drafts and PageLayoutDraft from a PageRevision (sectionRevisionIds + layoutJson). Never writes live. Every stored URL (imageUrl and
 * style.background.imageUrl) and block key is re-validated against the CURRENT tenant and the registry; invalid ones are dropped (the image is cleared, the
 * block is skipped) and reported. Refuses with `drafts_exist` while any draft or draft layout exists, unless `replaceDrafts`.
 * Layout fidelity: a revision that recorded named slots restores them; otherwise single-slot pages (home, about) restore the recorded order; for the two-slot
 * pages a revision without recorded slots restores hidden/removed only (the slot of each block was never stored).
 */
export async function restoreRevision(tenantId: string, pageKey: PageKey, input: { userId: string; revisionId: string; replaceDrafts: boolean; idempotencyKey?: string }): Promise<RestoreRevisionResult> {
  const out = await withTenantContext(tenantId, async (tx): Promise<RestoreRevisionResult> => {
    const lay = await lockPageLayoutWithAdvisory(tx, tenantId, pageKey);
    await SECTION_LOCK(tx, tenantId, pageKey);
    const prior = await idempotencyReplay(tx, tenantId, input.userId, input.idempotencyKey, "restore-revision", pageKey);
    if (prior === "reused") return { kind: "key_reused" };
    if (prior) {
      return { kind: "ok", replayed: true, versions: isObj(prior.versions) ? (prior.versions as Record<string, string>) : {}, draftLayoutVersion: typeof prior.draftLayoutVersion === "string" ? prior.draftLayoutVersion : "none", restored: [], dropped: { invalidImages: [], invalidBlocks: [], missing: 0 }, releaseCandidates: [] };
    }
    const rev = await tx.pageRevision.findFirst({ where: { id: input.revisionId, tenantId, pageKey } });
    if (!rev) return { kind: "revision_not_found" };

    const rows = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null } });
    const lives = new Map<string, SectionContent>();
    const drafts = new Map<string, SectionContent>();
    for (const r of rows) (r.publishedAt ? lives : drafts).set(r.sectionKey, r);
    const hasDraftLayout = layoutVersionOf(lay) !== "none";
    if ((drafts.size > 0 || hasDraftLayout) && !input.replaceDrafts) return { kind: "drafts_exist" };

    // ---- the revision's rows (some may have been compacted away: counted as missing)
    const revRows = rev.sectionRevisionIds.length ? await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, id: { in: rev.sectionRevisionIds } } }) : [];
    const missing = rev.sectionRevisionIds.length - revRows.length;
    const coreKeys = new Set(SECTION_INVENTORY[pageKey].map((s) => s.key));
    const dyn = revRows.filter((r) => !coreKeys.has(r.sectionKey));
    const foreign = dyn.length
      ? new Set((await tx.sectionContent.findMany({ where: { tenantId, sectionKey: { in: dyn.map((r) => r.sectionKey) }, NOT: { pageKey } }, select: { sectionKey: true }, distinct: ["sectionKey"] })).map((r) => r.sectionKey))
      : new Set<string>();
    const invalidBlocks: string[] = [];
    const perType = new Map<string, number>();
    const valid: SectionContent[] = [];
    for (const r of [...revRows].sort((a, b) => a.order - b.order || (a.sectionKey < b.sectionKey ? -1 : 1))) {
      if (coreKeys.has(r.sectionKey)) { valid.push(r); continue; }
      const def = r.blockType ? getBlockDefinition(r.blockType) : undefined;
      const n = perType.get(def?.type ?? "") ?? 0;
      if (!def || def.core || !def.allowedPages.includes(pageKey) || !blockKeyOk(r.sectionKey, def.type) || foreign.has(r.sectionKey) || KIND_C_PAGE_KEYS.includes(pageKey) || n >= def.maxPerPage) {
        invalidBlocks.push(r.sectionKey);
        continue;
      }
      perType.set(def.type, n + 1);
      valid.push(r);
    }
    const validKeys = new Set(valid.map((r) => r.sectionKey));

    // ---- clear the current drafts (replaceDrafts) and the draft layout
    const replaced = [...drafts.values()];
    if (replaced.length) await tx.$executeRaw`DELETE FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "id" = ANY(${replaced.map((d) => d.id)}::text[]) AND "publishedAt" IS NULL`;

    // ---- build the drafts (re-validating URLs); a section whose content equals the current live row needs no draft
    const invalidImages: string[] = [];
    const versions: Record<string, string> = {};
    const restored: string[] = [];
    let nextOrder = Math.max(-1, ...rows.map((r) => r.order)) + 1;
    const orderOf = new Map<string, number>();
    for (const r of valid) {
      let imageUrl = r.imageUrl;
      let imageAlt = r.imageAlt;
      let style: Prisma.InputJsonValue | null = r.style == null ? null : (r.style as Prisma.InputJsonValue);
      if (imageUrl && !validImageUrl(imageUrl, tenantId)) { imageUrl = null; imageAlt = null; invalidImages.push(r.sectionKey); }
      const bg = styleImageUrl(style);
      if (bg && !validImageUrl(bg, tenantId)) { style = stripStyleImage(style); if (!invalidImages.includes(r.sectionKey)) invalidImages.push(r.sectionKey); }
      const live = lives.get(r.sectionKey);
      const cand = { ...r, imageUrl, imageAlt, style } as unknown as SectionContent;
      if (live && sameContent(cand, live)) { orderOf.set(r.sectionKey, live.order); continue; }
      const order = live?.order ?? (coreKeys.has(r.sectionKey) ? r.order : nextOrder++);
      orderOf.set(r.sectionKey, order);
      const row = await tx.sectionContent.create({
        data: {
          tenantId, pageKey, sectionKey: r.sectionKey, locale: CMS_LOCALE,
          headline: r.headline, subheadline: r.subheadline, body: r.body, imageUrl, imageAlt, blockType: r.blockType, variant: r.variant, label: r.label,
          ...(style != null ? { style } : {}), ...(r.deviceVisibility != null ? { deviceVisibility: r.deviceVisibility as Prisma.InputJsonValue } : {}),
          order, isVisible: live?.isVisible ?? r.isVisible, publishedAt: null, revisionOf: live?.id ?? null,
          contentVersion: live ? live.contentVersion + 1 : 0,
        },
      });
      versions[r.sectionKey] = String(row.contentVersion);
      restored.push(r.sectionKey);
    }

    // ---- the draft layout
    const lj = isObj(rev.layoutJson) ? rev.layoutJson : {};
    const orderTriples = Array.isArray(lj.order) ? (lj.order as unknown[]).filter((t): t is [string, number, boolean] => Array.isArray(t) && typeof t[0] === "string") : [];
    const recSlots = parseLayoutDraft({ slots: lj.slots ?? {} });
    const slotNames = getPageSlots(pageKey);
    const alive = new Set<string>([...coreKeys, ...[...lives.keys()].filter((k) => !coreKeys.has(k) && validKeys.has(k)), ...valid.map((r) => r.sectionKey).filter((k) => !coreKeys.has(k))]);
    const removed = [...lives.keys()].filter((k) => !coreKeys.has(k) && !validKeys.has(k));
    for (const k of removed) alive.delete(k);
    const recVisible = new Map(orderTriples.map((t) => [t[0], t[2] !== false] as const));
    const hidden = [...alive].filter((k) => (recVisible.has(k) ? !recVisible.get(k) : lives.has(k) ? !lives.get(k)!.isVisible : false));
    const seqKey = (k: string) => orderOf.get(k) ?? lives.get(k)?.order ?? Number.MAX_SAFE_INTEGER;
    let slots: Record<string, string[]> = {};
    const recordedSlots = recSlots && Object.values(recSlots.slots).some((s) => s.length > 0);
    if (recordedSlots) {
      const placed = new Set<string>();
      for (const [n, keys] of Object.entries(recSlots!.slots)) {
        const target = slotNames.includes(n) ? n : slotNames[0];
        for (const k of keys) if (alive.has(k) && !placed.has(k)) { (slots[target] ??= []).push(k); placed.add(k); }
      }
      const rest = [...alive].filter((k) => !placed.has(k)).sort((a, b) => seqKey(a) - seqKey(b) || (a < b ? -1 : 1));
      if (rest.length) (slots[slotNames[0]] ??= []).push(...rest);
    } else if (slotNames.length === 1 && orderTriples.length) {
      const seq = new Map(orderTriples.map((t) => [t[0], t[1]] as const));
      slots = { [slotNames[0]]: [...alive].sort((a, b) => (seq.get(a) ?? seqKey(a)) - (seq.get(b) ?? seqKey(b)) || (a < b ? -1 : 1)) };
    } else if (slotNames.length > 1 && alive.size > 0) {
      // Gap 3: the revision recorded no slots (published before slots were always recorded). Restore the ORDER from sectionRevisionIds; the slot of each block comes from the
      // latest revision's recorded slots (the current live placement), defaulting to the first slot.
      const idxOf = new Map<string, number>();
      for (const r of revRows) { const i = rev.sectionRevisionIds.indexOf(r.id); if (i >= 0) idxOf.set(r.sectionKey, i); }
      const latest = await tx.pageRevision.findFirst({ where: { tenantId, pageKey }, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], select: { layoutJson: true } });
      const cur = latest && isObj(latest.layoutJson) ? parseLayoutDraft({ slots: latest.layoutJson.slots ?? {} }) : null;
      const memb = new Map<string, string>();
      if (cur) for (const [n, keys] of Object.entries(cur.slots)) for (const k of keys) if (slotNames.includes(n)) memb.set(k, n);
      for (const k of alive) {
        const n = memb.get(k) ?? slotNames[0];
        (slots[n] ??= []).push(k);
      }
      for (const n of Object.keys(slots)) slots[n].sort((a, b) => (idxOf.get(a) ?? 1e9 + seqKey(a)) - (idxOf.get(b) ?? 1e9 + seqKey(b)) || (a < b ? -1 : 1));
    }
    const liveSeq = [...lives.values()].filter((r) => alive.has(r.sectionKey)).sort((a, b) => a.order - b.order || (a.sectionKey < b.sectionKey ? -1 : 1)).map((r) => r.sectionKey);
    const curHidden = new Set([...lives.values()].filter((r) => !r.isVisible).map((r) => r.sectionKey));
    const orderDiffers = Object.values(slots).flat().filter((k) => lives.has(k)).join(",") !== liveSeq.join(",");
    const needLayout = (pageKey as string) !== GLOBAL_PAGE_KEY && (removed.length > 0 || hidden.length !== [...alive].filter((k) => curHidden.has(k)).length || hidden.some((k) => !curHidden.has(k)) || (Object.keys(slots).length > 0 && (orderDiffers || valid.some((r) => !lives.has(r.sectionKey)))));
    let draftLayoutVersion = "none";
    const layoutJson = JSON.stringify(needLayout ? { slots, hidden, removed } : {});
    if (needLayout || hasDraftLayout) {
      const upd = await tx.$queryRaw<{ updatedAt: Date }[]>`UPDATE "PageLayoutDraft" SET "json" = ${layoutJson}::jsonb, "updatedAt" = GREATEST(${NOW_SQL}, "updatedAt" + interval '1 millisecond') WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} RETURNING "updatedAt"`;
      if (needLayout) draftLayoutVersion = upd[0].updatedAt.toISOString();
    }
    const freshDrafts = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null, publishedAt: null }, select: { sectionKey: true, contentVersion: true } });
    for (const d of freshDrafts) versions[d.sectionKey] = String(d.contentVersion);
    if (input.idempotencyKey) {
      let resp: Prisma.InputJsonValue = { pageKey, versions, draftLayoutVersion };
      if (JSON.stringify(resp).length > IDEMPOTENCY_RESPONSE_MAX_BYTES) resp = { pageKey, versions: {}, draftLayoutVersion };
      await tx.editorIdempotency.create({ data: { tenantId, userId: input.userId, key: input.idempotencyKey, route: "restore-revision", status: 200, responseJson: resp } });
    }
    return { kind: "ok", replayed: false, versions, draftLayoutVersion, restored, dropped: { invalidImages, invalidBlocks, missing }, releaseCandidates: imageUrlsOf(replaced) };
  });
  if (out.kind === "ok" && !out.replayed && out.releaseCandidates.length) {
    const { releaseUnreferencedAssets } = await import("./media-service");
    await releaseUnreferencedAssets(tenantId, out.releaseCandidates).catch(() => undefined);
  }
  return out;
}

// ---- what changed (revision vs current live) -------------------------------------------------------------------------------
export type DiffField = { field: string; live: string | null; revision: string | null };
export type RevisionDiff = {
  revisionId: string;
  pageKey: string;
  publishedAt: string;
  sections: { sectionKey: string; status: "changed" | "only_in_revision" | "only_live"; fields: DiffField[] }[];
  layout: { sectionKey: string; field: "order" | "isVisible"; live: number | boolean | null; revision: number | boolean | null }[];
  unchangedCount: number;
  unavailable: number;
};

const clip = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = typeof v === "string" ? v : canon(v);
  return s.length > 300 ? `${s.slice(0, 300)}...` : s;
};

/** Read-only: field-level comparison of the revision's sections against the page's CURRENT live rows. `live` = what visitors see now, `revision` = what restoring would bring back. */
export async function diffRevisionAgainstLive(tenantId: string, revisionId: string): Promise<RevisionDiff | null> {
  return withTenantContext(tenantId, async (tx) => {
    const rev = await tx.pageRevision.findFirst({ where: { id: revisionId, tenantId } });
    if (!rev) return null;
    const revRows = rev.sectionRevisionIds.length ? await tx.sectionContent.findMany({ where: { tenantId, pageKey: rev.pageKey, locale: CMS_LOCALE, id: { in: rev.sectionRevisionIds } } }) : [];
    const liveRows = await tx.sectionContent.findMany({ where: { tenantId, pageKey: rev.pageKey, locale: CMS_LOCALE, publishedAt: { not: null }, supersededAt: null } });
    const live = new Map(liveRows.map((r) => [r.sectionKey, r]));
    const then = new Map(revRows.map((r) => [r.sectionKey, r]));
    const sections: RevisionDiff["sections"] = [];
    let unchangedCount = 0;
    for (const k of [...new Set([...then.keys(), ...live.keys()])].sort()) {
      const a = then.get(k);
      const b = live.get(k);
      if (a && !b) { sections.push({ sectionKey: k, status: "only_in_revision", fields: [] }); continue; }
      if (!a && b) { sections.push({ sectionKey: k, status: "only_live", fields: [] }); continue; }
      if (!a || !b) continue;
      const fields: DiffField[] = [];
      for (const f of CONTENT_FIELDS) if (a[f] !== b[f]) fields.push({ field: f, live: clip(b[f]), revision: clip(a[f]) });
      for (const f of ["blockType", "style", "deviceVisibility"] as const) if (canon(a[f]) !== canon(b[f])) fields.push({ field: f, live: clip(b[f]), revision: clip(a[f]) });
      if (fields.length) sections.push({ sectionKey: k, status: "changed", fields });
      else unchangedCount++;
    }
    const lj = isObj(rev.layoutJson) ? rev.layoutJson : {};
    const triples = Array.isArray(lj.order) ? (lj.order as unknown[]).filter((t): t is [string, number, boolean] => Array.isArray(t) && typeof t[0] === "string") : [];
    const layout: RevisionDiff["layout"] = [];
    for (const [k, o, v] of triples) {
      const l = live.get(k);
      if (!l) continue;
      if (l.order !== o) layout.push({ sectionKey: k, field: "order", live: l.order, revision: o });
      if (l.isVisible !== (v !== false)) layout.push({ sectionKey: k, field: "isVisible", live: l.isVisible, revision: v !== false });
    }
    return { revisionId: rev.id, pageKey: rev.pageKey, publishedAt: rev.publishedAt.toISOString(), sections, layout, unchangedCount, unavailable: rev.sectionRevisionIds.length - revRows.length };
  });
}

// ---- history compaction (17.17 s9.8) ---------------------------------------------------------------------------------------
/**
 * Deletes superseded SectionContent history rows of ONE page that are not referenced by the latest 50 PageRevision.sectionRevisionIds[] and were superseded
 * before the oldest kept revision (so legacy per-section history newer than the window is never touched, and a page with no PageRevision is not compacted).
 * Batches of 200 rows; each batch is its own short transaction holding the page lock for 3 round trips (lock, select-and-delete in one statement). Images the
 * deleted rows used are released afterwards through releaseUnreferencedAssets (which keeps anything still referenced).
 */
export async function compactPageHistory(tenantId: string, pageKey: string, opts: { maxBatches?: number } = {}): Promise<{ deleted: number; batches: number; maxLockMs: number; released: number }> {
  const keep = await withTenantContext(tenantId, (tx) =>
    tx.pageRevision.findMany({ where: { tenantId, pageKey }, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], take: PAGE_REVISIONS_KEPT, select: { publishedAt: true, sectionRevisionIds: true } })
  );
  const stats = { deleted: 0, batches: 0, maxLockMs: 0, released: 0 };
  if (!keep.length) return stats;
  const keepIds = [...new Set(keep.flatMap((r) => r.sectionRevisionIds))];
  const cutoff = keep[keep.length - 1].publishedAt.toISOString();
  const { releaseUnreferencedAssets } = await import("./media-service");
  for (let b = 0; b < (opts.maxBatches ?? 50); b++) {
    const t = await withTenantContext(tenantId, async (tx) => {
      await lockPageLayout(tx, tenantId, pageKey);
      const t0 = Date.now();
      const gone = await tx.$queryRaw<{ imageUrl: string | null; style: unknown }[]>`WITH doomed AS (SELECT "id" FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey} AND "locale" = ${CMS_LOCALE} AND "publishedAt" IS NOT NULL AND "supersededAt" IS NOT NULL AND "supersededAt" < ${cutoff}::timestamp AND NOT ("id" = ANY(${keepIds}::text[])) ORDER BY "supersededAt", "id" LIMIT ${HISTORY_COMPACT_BATCH} FOR UPDATE SKIP LOCKED) DELETE FROM "SectionContent" s USING doomed d WHERE s."id" = d."id" RETURNING s."imageUrl", s."style"`;
      return { gone, ms: Date.now() - t0 };
    });
    if (!t.gone.length) break;
    stats.batches++;
    stats.deleted += t.gone.length;
    stats.maxLockMs = Math.max(stats.maxLockMs, t.ms);
    const urls = imageUrlsOf(t.gone);
    if (urls.length) stats.released += (await releaseUnreferencedAssets(tenantId, urls).catch(() => [] as string[])).length;
    if (t.gone.length < HISTORY_COMPACT_BATCH) break;
  }
  return stats;
}
