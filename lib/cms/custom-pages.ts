import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidateTag, unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withTenantContext } from "@/lib/auth-db";
import { getNumericLimit } from "@/lib/billing/feature-flags";
import type { PlanTier } from "@/lib/plans";
import { releaseAssetsTx } from "@/lib/storage-assets";
import { purgeCaseStudyImages } from "@/lib/case-studies/service";
import { releasableUrls } from "./image-references";
import { applyLayoutDraft, publishPage, type PublishPageResult } from "./content-service";
import { previewPublishPage } from "./preview-publish";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import type { PageKey } from "./shared";
import {
  CUSTOM_PAGES_LIMIT_KEY, CUSTOM_PAGE_ID_RE, MAX_REDIRECTS_PER_PAGE, NAV_ITEMS_MAX, NAV_LABEL_MAX, REDIRECT_TTL_DAYS, STATIC_CUSTOM_PAGES_CAP, TEMPLATE_BLOCKS,
  checkSlug, checkTitle, customPageIdOf, customPageKey, customPagePath, isCustomPageKey, type CustomTemplate,
} from "./custom-pages-shared";

// Module 17 / 17.13 server side: custom pages (CRUD, slug + redirects, plan limit, starter templates through the page-save path, publish / unpublish,
// storefront + nav readers). Every query runs in withTenantContext (RLS) and ALSO filters by tenantId. A custom page's content lives under pageKey "custom:<id>".

export const customPagesCacheTag = (tenantId: string): string => `custom-pages:${tenantId}`;
const revalidateCustom = (tenantId: string) => revalidateTag(customPagesCacheTag(tenantId), "max");

export type CustomPageDTO = {
  id: string;
  pageKey: string;
  slug: string;
  title: string;
  path: string;
  isPublished: boolean;
  showInNav: boolean;
  navLabel: string | null;
  navOrder: number;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  createdAt: string;
  updatedAt: string;
};
type Row = { id: string; slug: string; title: string; isPublished: boolean; showInNav: boolean; navLabel: string | null; navOrder: number; createdAt: Date; updatedAt: Date };
type Seo = { metaTitle: string | null; metaDescription: string | null; ogImage: string | null };
const toDTO = (r: Row, seo?: Seo | null): CustomPageDTO => ({
  id: r.id, pageKey: customPageKey(r.id), slug: r.slug, title: r.title, path: customPagePath(r.slug), isPublished: r.isPublished, showInNav: r.showInNav, navLabel: r.navLabel, navOrder: r.navOrder,
  metaTitle: seo?.metaTitle ?? null, metaDescription: seo?.metaDescription ?? null, ogImage: seo?.ogImage ?? null, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

export type CustomPageError = { ok: false; status: 400 | 403 | 404 | 409; code: "validation" | "slug_invalid" | "slug_reserved" | "slug_taken" | "plan_limit" | "not_found" | "in_use"; message: string; fields?: Record<string, string> };
const err = (status: CustomPageError["status"], code: CustomPageError["code"], message: string, fields?: Record<string, string>): CustomPageError => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });

/** `custom-pages` cap for the tenant's plan: FeatureFlag row (live matrix) else the static fallback. null = unlimited. */
export async function getCustomPagesCap(tenantId: string): Promise<number | null> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
  const plan = (t?.plan ?? "startup") as PlanTier;
  const f = await getNumericLimit(plan, CUSTOM_PAGES_LIMIT_KEY);
  return f.found && f.enabled ? f.limit : STATIC_CUSTOM_PAGES_CAP[plan];
}

const idLock = (tx: Prisma.TransactionClient, tenantId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}::text || ${"custom-pages"}::text))`;

/** Does `custom:<id>` name an existing page of THIS tenant? (the only place a custom pageKey becomes trusted; routes call it before touching content) */
export async function customPageExists(tenantId: string, pageKey: unknown): Promise<boolean> {
  if (!isCustomPageKey(pageKey)) return false;
  const id = customPageIdOf(pageKey);
  if (!id) return false;
  const row = await withTenantContext(tenantId, (tx) => tx.customPage.findFirst({ where: { id, tenantId }, select: { id: true } }));
  return row !== null;
}

/** Route helper: the key as a `PageKey` when it is a built-in key, or a custom key of this tenant (cast: the content pipeline treats `custom:*` generically). Null = 404 unknown_page. */
export async function resolveEditablePageKey(tenantId: string, pageKey: unknown, isBuiltIn: (v: unknown) => v is PageKey): Promise<PageKey | null> {
  if (isBuiltIn(pageKey) || pageKey === "global") return pageKey as PageKey; // 17.10 10.4: "global" = the shared header / footer
  return (await customPageExists(tenantId, pageKey)) ? (pageKey as PageKey) : null;
}

async function seoOf(tx: Prisma.TransactionClient, tenantId: string, ids: string[]): Promise<Map<string, Seo>> {
  const rows = ids.length ? await tx.pageConfig.findMany({ where: { tenantId, pageKey: { in: ids.map(customPageKey) } }, select: { pageKey: true, metaTitle: true, metaDescription: true, ogImage: true } }) : [];
  return new Map(rows.map((r) => [r.pageKey.slice("custom:".length), r]));
}

export async function listCustomPages(tenantId: string): Promise<{ pages: CustomPageDTO[]; cap: number | null }> {
  const cap = await getCustomPagesCap(tenantId);
  const pages = await withTenantContext(tenantId, async (tx) => {
    const rows = await tx.customPage.findMany({ where: { tenantId }, orderBy: [{ navOrder: "asc" }, { createdAt: "asc" }] });
    const seo = await seoOf(tx, tenantId, rows.map((r) => r.id));
    return rows.map((r) => toDTO(r, seo.get(r.id)));
  });
  return { pages, cap };
}

export async function getCustomPage(tenantId: string, id: string): Promise<CustomPageDTO | null> {
  if (!CUSTOM_PAGE_ID_RE.test(id)) return null;
  return withTenantContext(tenantId, async (tx) => {
    const r = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!r) return null;
    return toDTO(r, (await seoOf(tx, tenantId, [id])).get(id));
  });
}

const base36 = (n: number) => Array.from(randomBytes(n)).map((b) => (b % 36).toString(36)).join("");
export const newBlockKey = (type: string): string => `${type}-${base36(10)}`;
const newPageId = (): string => `c${base36(15)}`; // 16 chars, ^[a-z0-9]{8,32}$ (cuid-compatible shape)

async function slugConflict(tx: Prisma.TransactionClient, tenantId: string, slug: string, selfId: string | null): Promise<boolean> {
  const now = new Date();
  await tx.pageRedirect.deleteMany({ where: { tenantId, expiresAt: { lt: now } } });
  const page = await tx.customPage.findFirst({ where: { tenantId, slug, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } });
  if (page) return true;
  // Another page's live redirect still owns this address (the page's OWN old slug may be reused: the redirect is dropped by the caller).
  const red = await tx.pageRedirect.findFirst({ where: { tenantId, fromSlug: slug, ...(selfId ? { toPageId: { not: selfId } } : {}) }, select: { id: true } });
  return red !== null;
}

export type CreateInput = { tenantId: string; userId: string; title: unknown; slug: unknown; template?: CustomTemplate };

export async function createCustomPage(input: CreateInput): Promise<{ ok: true; page: CustomPageDTO } | CustomPageError> {
  const { tenantId } = input;
  const t = checkTitle(input.title);
  if (!t.ok) return err(400, "validation", t.message, { title: t.message });
  const s = checkSlug(input.slug);
  if (!s.ok) return err(400, s.code, s.message, { slug: s.message });
  const cap = await getCustomPagesCap(tenantId);
  const id = newPageId();
  const made = await withTenantContext(tenantId, async (tx): Promise<{ ok: true; row: Row } | CustomPageError> => {
    await idLock(tx, tenantId);
    if (cap !== null && (await tx.customPage.count({ where: { tenantId } })) >= cap) return err(403, "plan_limit", `Your plan allows ${cap} custom page${cap === 1 ? "" : "s"}. Delete one or upgrade to add more.`);
    if (await slugConflict(tx, tenantId, s.slug, null)) return err(409, "slug_taken", "Another page already uses that web address.", { slug: "Already in use." });
    const count = await tx.customPage.count({ where: { tenantId } });
    const row = await tx.customPage.create({ data: { id, tenantId, slug: s.slug, title: t.title, navOrder: count } });
    return { ok: true, row };
  });
  if (!made.ok) return made;
  const template = input.template ?? "blank";
  try {
    await seedStarterBlocks(tenantId, input.userId, customPageKey(id) as PageKey, template);
  } catch (e) {
    await withTenantContext(tenantId, (tx) => tx.customPage.deleteMany({ where: { id, tenantId } })).catch(() => undefined);
    throw e;
  }
  revalidateCustom(tenantId);
  return { ok: true, page: toDTO(made.row) };
}

/** Starter blocks go through applyLayoutDraft (the page-save path): validation, caps, locks and key rules are the production ones. The result is DRAFT content only. */
async function seedStarterBlocks(tenantId: string, userId: string, pageKey: PageKey, template: CustomTemplate): Promise<void> {
  const blocks = TEMPLATE_BLOCKS[template].map((b) => ({ ...b, key: newBlockKey(b.type) }));
  const res = await applyLayoutDraft(tenantId, pageKey, {
    userId,
    iconNames: SECTION_ICON_NAMES,
    sections: Object.fromEntries(blocks.map((b) => [b.key, { values: b.values, expectedVersion: "none" }])),
    layout: { slots: { "above-content": blocks.map((b) => b.key), "below-content": [] }, hidden: [], removed: [], added: blocks.map((b) => ({ key: b.key, type: b.type })), expectedVersion: "none" },
  });
  if (res.kind !== "ok") throw new Error(`custom_page_starter_failed:${res.kind}${res.kind === "rejected" ? `:${res.code}:${JSON.stringify(res.fields ?? {})}` : ""}`);
}

export type UpdateInput = {
  title?: unknown; slug?: unknown; showInNav?: unknown; navLabel?: unknown; navOrder?: unknown;
  metaTitle?: unknown; metaDescription?: unknown; ogImage?: unknown;
};

export async function updateCustomPage(tenantId: string, id: string, input: UpdateInput): Promise<{ ok: true; page: CustomPageDTO; renamed: boolean; slugChanged: boolean; before: { title: string; slug: string } } | CustomPageError> {
  if (!CUSTOM_PAGE_ID_RE.test(id)) return err(404, "not_found", "Page not found.");
  const data: Prisma.CustomPageUpdateInput = {};
  const fields: Record<string, string> = {};
  let title: string | undefined;
  let slug: string | undefined;
  if (input.title !== undefined) { const t = checkTitle(input.title); if (t.ok) { title = t.title; data.title = t.title; } else fields.title = t.message; }
  if (input.slug !== undefined) {
    const s = checkSlug(input.slug);
    if (s.ok) slug = s.slug;
    else return err(400, s.code, s.message, { slug: s.message });
  }
  if (input.showInNav !== undefined) { if (typeof input.showInNav === "boolean") data.showInNav = input.showInNav; else fields.showInNav = "Must be true or false."; }
  if (input.navLabel !== undefined) {
    if (input.navLabel === null || input.navLabel === "") data.navLabel = null;
    else if (typeof input.navLabel === "string" && input.navLabel.trim().length >= 1 && input.navLabel.trim().length <= NAV_LABEL_MAX && !/[\u0000-\u001f\u007f<>]/.test(input.navLabel)) data.navLabel = input.navLabel.trim();
    else fields.navLabel = `Use 1 to ${NAV_LABEL_MAX} characters without < or >.`;
  }
  if (input.navOrder !== undefined) { if (typeof input.navOrder === "number" && Number.isInteger(input.navOrder) && input.navOrder >= 0 && input.navOrder <= 1000) data.navOrder = input.navOrder; else fields.navOrder = "Must be a whole number from 0 to 1000."; }
  const seo: Partial<Seo> = {};
  if (input.metaTitle !== undefined) { if (input.metaTitle === null || input.metaTitle === "") seo.metaTitle = null; else if (typeof input.metaTitle === "string" && input.metaTitle.length <= 200) seo.metaTitle = input.metaTitle.trim(); else fields.metaTitle = "Keep the title under 200 characters."; }
  if (input.metaDescription !== undefined) { if (input.metaDescription === null || input.metaDescription === "") seo.metaDescription = null; else if (typeof input.metaDescription === "string" && input.metaDescription.length <= 500) seo.metaDescription = input.metaDescription.trim(); else fields.metaDescription = "Keep the description under 500 characters."; }
  if (input.ogImage !== undefined) {
    if (input.ogImage === null || input.ogImage === "") seo.ogImage = null;
    else {
      const { isTenantImageUrl } = await import("@/lib/case-studies/shared");
      if (typeof input.ogImage === "string" && isTenantImageUrl(input.ogImage, tenantId)) seo.ogImage = input.ogImage;
      else fields.ogImage = "Use an image uploaded to this store.";
    }
  }
  if (Object.keys(fields).length) return err(400, "validation", "Some fields are invalid.", fields);

  const out = await withTenantContext(tenantId, async (tx) => {
    await idLock(tx, tenantId);
    const cur = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!cur) return err(404, "not_found", "Page not found.");
    const slugChanged = slug !== undefined && slug !== cur.slug;
    if (slugChanged && slug !== undefined) {
      if (await slugConflict(tx, tenantId, slug, id)) return err(409, "slug_taken", "Another page already uses that web address.", { slug: "Already in use." });
      // Redirects point at the page ID, so chains are impossible by construction; going back to an old slug drops that redirect.
      await tx.pageRedirect.deleteMany({ where: { tenantId, fromSlug: slug, toPageId: id } });
      const mine = await tx.pageRedirect.findMany({ where: { tenantId, toPageId: id }, orderBy: { createdAt: "asc" }, select: { id: true } });
      const excess = mine.length - (MAX_REDIRECTS_PER_PAGE - 1);
      if (excess > 0) await tx.pageRedirect.deleteMany({ where: { id: { in: mine.slice(0, excess).map((m) => m.id) } } });
      await tx.pageRedirect.create({ data: { tenantId, fromSlug: cur.slug, toPageId: id, expiresAt: new Date(Date.now() + REDIRECT_TTL_DAYS * 86_400_000) } });
      data.slug = slug;
    }
    const row = await tx.customPage.update({ where: { id }, data });
    if (Object.keys(seo).length) {
      const pageKey = customPageKey(id);
      await tx.pageConfig.upsert({ where: { tenantId_pageKey: { tenantId, pageKey } }, create: { tenantId, pageKey, ...seo }, update: seo });
    }
    const dto = toDTO(row, (await seoOf(tx, tenantId, [id])).get(id));
    return { ok: true as const, page: dto, renamed: title !== undefined && title !== cur.title, slugChanged, before: { title: cur.title, slug: cur.slug } };
  });
  if (out.ok) revalidateCustom(tenantId);
  return out;
}

function copyTitle(title: string): string {
  const suffix = " (copy)";
  return `${title.slice(0, 120 - suffix.length)}${suffix}`;
}

/** Duplicate: a new DRAFT page whose blocks are the source's effective (draft-wins) blocks with fresh keys. Plan limit and slug rules apply. */
export async function duplicateCustomPage(tenantId: string, id: string): Promise<{ ok: true; page: CustomPageDTO } | CustomPageError> {
  if (!CUSTOM_PAGE_ID_RE.test(id)) return err(404, "not_found", "Page not found.");
  const cap = await getCustomPagesCap(tenantId);
  const newId = newPageId();
  const srcKey = customPageKey(id);
  const dstKey = customPageKey(newId);
  const made = await withTenantContext(tenantId, async (tx): Promise<{ ok: true; row: Row } | CustomPageError> => {
    await idLock(tx, tenantId);
    const src = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!src) return err(404, "not_found", "Page not found.");
    if (cap !== null && (await tx.customPage.count({ where: { tenantId } })) >= cap) return err(403, "plan_limit", `Your plan allows ${cap} custom page${cap === 1 ? "" : "s"}. Delete one or upgrade to add more.`);
    let slug = "";
    for (let n = 1; n <= 50 && !slug; n++) {
      const suffix = n === 1 ? "-copy" : `-copy-${n}`;
      const cand = `${src.slug.slice(0, 60 - suffix.length).replace(/-+$/, "")}${suffix}`;
      if (checkSlug(cand).ok && !(await slugConflict(tx, tenantId, cand, null))) slug = cand;
    }
    if (!slug) return err(409, "slug_taken", "Could not find a free web address for the copy.");
    const rows = await tx.sectionContent.findMany({ where: { tenantId, pageKey: srcKey, supersededAt: null, blockType: { not: null } }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
    const effective = new Map<string, (typeof rows)[number]>();
    for (const r of rows) { const cur = effective.get(r.sectionKey); if (!cur || (r.publishedAt === null && cur.publishedAt !== null)) effective.set(r.sectionKey, r); }
    const layoutRow = await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey: srcKey } }, select: { json: true } });
    const lj = (layoutRow?.json ?? {}) as { slots?: Record<string, unknown>; hidden?: unknown; removed?: unknown };
    const removed = new Set(Array.isArray(lj.removed) ? (lj.removed as string[]) : []);
    const keyMap = new Map<string, string>();
    const order: string[] = [];
    // Slot order first (draft layout when it has one), then the remaining blocks by stored order.
    const slotted = lj.slots ? Object.values(lj.slots).flat().filter((k): k is string => typeof k === "string") : [];
    for (const k of [...slotted, ...effective.keys()]) if (effective.has(k) && !removed.has(k) && !keyMap.has(k)) { keyMap.set(k, newBlockKey(effective.get(k)!.blockType ?? "block")); order.push(k); }
    const row = await tx.customPage.create({ data: { id: newId, tenantId, slug, title: copyTitle(src.title), navOrder: await tx.customPage.count({ where: { tenantId } }) } });
    let i = 0;
    for (const k of order) {
      const r = effective.get(k)!;
      await tx.sectionContent.create({ data: { tenantId, pageKey: dstKey, sectionKey: keyMap.get(k)!, locale: r.locale, blockType: r.blockType, order: i++, isVisible: r.isVisible, publishedAt: null, contentVersion: 0, headline: r.headline, subheadline: r.subheadline, body: r.body, imageUrl: r.imageUrl, imageAlt: r.imageAlt, variant: r.variant, label: r.label, ...(r.style != null ? { style: r.style as Prisma.InputJsonValue } : {}), ...(r.deviceVisibility != null ? { deviceVisibility: r.deviceVisibility as Prisma.InputJsonValue } : {}) } });
    }
    const hiddenSrc = new Set(Array.isArray(lj.hidden) ? (lj.hidden as string[]) : []);
    const json = { slots: { "above-content": order.map((k) => keyMap.get(k)!), "below-content": [] as string[] }, hidden: order.filter((k) => hiddenSrc.has(k)).map((k) => keyMap.get(k)!), removed: [] as string[] };
    await tx.pageLayoutDraft.upsert({ where: { tenantId_pageKey: { tenantId, pageKey: dstKey } }, create: { tenantId, pageKey: dstKey, json }, update: { json } });
    return { ok: true, row };
  });
  if (!made.ok) return made;
  revalidateCustom(tenantId);
  return { ok: true, page: toDTO(made.row) };
}

export type PublishCustomResult =
  | { ok: true; page: CustomPageDTO; revisionId: string | null; changes: number; replayed: boolean }
  | CustomPageError
  | { ok: false; status: 409 | 422; code: "stale_edit" | "layout_conflict" | "hard_failure" | "idempotency_key_reused"; message: string; fields?: Record<string, unknown> };

/** Publish: the blocks go live through publishPage (same revision/idempotency/validation path as the editor), then the page flips to published. */
export async function publishCustomPage(tenantId: string, userId: string, id: string, idempotencyKey: string): Promise<PublishCustomResult> {
  const page = await getCustomPage(tenantId, id);
  if (!page) return err(404, "not_found", "Page not found.");
  const pageKey = customPageKey(id) as PageKey;
  const prev = await previewPublishPage(tenantId, pageKey);
  const hard = prev.warnings.filter((w) => w.severity === "hard_failure");
  if (hard.length) return { ok: false, status: 422, code: "hard_failure", message: "The page cannot be published until these problems are fixed.", fields: { warnings: hard } };
  const res: PublishPageResult = await publishPage(tenantId, pageKey, {
    userId, expectedVersions: prev.expectedVersions, draftLayoutVersion: prev.draftLayoutVersion, liveLayoutHash: prev.liveLayoutHash, includeGlobal: false, idempotencyKey, idempotencyRoute: "publish-page",
  });
  switch (res.kind) {
    case "stale_edit": return { ok: false, status: 409, code: "stale_edit", message: "The page changed while publishing. Try again." };
    case "layout_conflict": return { ok: false, status: 409, code: "layout_conflict", message: "The page order changed while publishing. Try again." };
    case "hard_failure": return { ok: false, status: 422, code: "hard_failure", message: "The page cannot be published until these problems are fixed.", fields: { warnings: res.warnings } };
    case "key_reused": return { ok: false, status: 409, code: "idempotency_key_reused", message: "This Idempotency-Key was already used for a different page." };
    case "ok": break;
  }
  const row = await withTenantContext(tenantId, (tx) => tx.customPage.update({ where: { id }, data: { isPublished: true } }));
  revalidateCustom(tenantId);
  return { ok: true, page: { ...page, isPublished: row.isPublished, updatedAt: row.updatedAt.toISOString() }, revisionId: res.revisionId, changes: res.changes.length, replayed: res.replayed };
}

/** Unpublish: the page 404s for visitors and leaves nav / sitemap; blocks, drafts and history are untouched. */
export async function unpublishCustomPage(tenantId: string, id: string): Promise<{ ok: true; page: CustomPageDTO; wasPublished: boolean } | CustomPageError> {
  if (!CUSTOM_PAGE_ID_RE.test(id)) return err(404, "not_found", "Page not found.");
  const out = await withTenantContext(tenantId, async (tx) => {
    const cur = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!cur) return null;
    const row = cur.isPublished ? await tx.customPage.update({ where: { id }, data: { isPublished: false } }) : cur;
    return { row, was: cur.isPublished };
  });
  if (!out) return err(404, "not_found", "Page not found.");
  revalidateCustom(tenantId);
  return { ok: true, page: toDTO(out.row), wasPublished: out.was };
}

/** Where else the page is referenced (warn, not block): the announcement link and the nav flag. */
export async function customPageUsage(tenantId: string, id: string): Promise<{ announcement: boolean; nav: boolean } | null> {
  return withTenantContext(tenantId, async (tx) => {
    const p = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!p) return null;
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { announcementLink: true } });
    const link = (t?.announcementLink ?? "").trim();
    return { announcement: link === customPagePath(p.slug) || link.startsWith(`${customPagePath(p.slug)}?`) || link.startsWith(`${customPagePath(p.slug)}#`), nav: p.showInNav && p.isPublished };
  });
}

/** Delete: the page row (redirects cascade), every SectionContent / PageConfig / draft / revision / idempotency row of its key, and the images only it used, in ONE transaction. */
export async function deleteCustomPage(tenantId: string, id: string, opts: { confirm: boolean }): Promise<{ ok: true; title: string; slug: string; blocks: number } | CustomPageError> {
  if (!CUSTOM_PAGE_ID_RE.test(id)) return err(404, "not_found", "Page not found.");
  const usage = await customPageUsage(tenantId, id);
  if (!usage) return err(404, "not_found", "Page not found.");
  if ((usage.announcement || usage.nav) && !opts.confirm) {
    return err(409, "in_use", `This page is ${[usage.announcement ? "the target of the store announcement link" : "", usage.nav ? "shown in the store menu" : ""].filter(Boolean).join(" and ")}. Confirm to delete it anyway.`, { confirm: "Send confirm=true to delete." });
  }
  const pageKey = customPageKey(id);
  let urls: string[] = [];
  let released: string[] = [];
  const out = await withTenantContext(tenantId, async (tx) => {
    await idLock(tx, tenantId);
    const cur = await tx.customPage.findFirst({ where: { id, tenantId } });
    if (!cur) return null;
    const cfg = await tx.pageConfig.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey } }, select: { ogImage: true } });
    const rows = await tx.sectionContent.findMany({ where: { tenantId, pageKey }, select: { imageUrl: true, style: true } });
    urls = [cfg?.ogImage, ...rows.map((r) => r.imageUrl), ...rows.map((r) => ((r.style as { background?: { imageUrl?: string } } | null)?.background?.imageUrl))].filter((u): u is string => typeof u === "string" && u.length > 0);
    await tx.sectionContent.deleteMany({ where: { tenantId, pageKey } });
    await tx.pageConfig.deleteMany({ where: { tenantId, pageKey } });
    await tx.pageLayoutDraft.deleteMany({ where: { tenantId, pageKey } });
    await tx.pageRevision.deleteMany({ where: { tenantId, pageKey } });
    await tx.customPage.delete({ where: { id } });
    released = await releasableUrls(tx, tenantId, urls); // after the deletes: only images nothing else uses
    await releaseAssetsTx(tx, tenantId, released);
    return { title: cur.title, slug: cur.slug, blocks: rows.length };
  });
  if (!out) return err(404, "not_found", "Page not found.");
  if (released.length) void purgeCaseStudyImages(tenantId, released).catch(() => undefined);
  revalidateCustom(tenantId);
  return { ok: true, ...out };
}

// ---- storefront readers --------------------------------------------------------------------------------------------------------------------
export type StorefrontCustomPage = { id: string; pageKey: string; slug: string; title: string; isPublished: boolean; updatedAt: Date };

async function readBySlug(tenantId: string, slug: string): Promise<{ page: StorefrontCustomPage | null; redirectTo: string | null }> {
  return withTenantContext(tenantId, async (tx) => {
    const p = await tx.customPage.findFirst({ where: { tenantId, slug }, select: { id: true, slug: true, title: true, isPublished: true, updatedAt: true } });
    if (p) return { page: { ...p, pageKey: customPageKey(p.id) }, redirectTo: null };
    const r = await tx.pageRedirect.findFirst({ where: { tenantId, fromSlug: slug, expiresAt: { gt: new Date() } }, select: { page: { select: { slug: true, isPublished: true } } } });
    return { page: null, redirectTo: r?.page.isPublished ? r.page.slug : null };
  });
}

/** Visitor lookup (cached, tag custom-pages:{t}); `fresh` (editor canvas / preview token) bypasses the cache and may see unpublished pages. */
export async function getCustomPageBySlug(tenantId: string, slug: string, fresh: boolean): Promise<{ page: StorefrontCustomPage | null; redirectTo: string | null }> {
  if (!checkSlug(slug).ok && !/^[a-z0-9-]{1,60}$/.test(slug)) return { page: null, redirectTo: null };
  if (fresh) return readBySlug(tenantId, slug);
  const cached = await unstable_cache(async () => {
    const r = await readBySlug(tenantId, slug);
    return { page: r.page ? { ...r.page, updatedAt: r.page.updatedAt.toISOString() } : null, redirectTo: r.redirectTo };
  }, ["storefront-custom-page", tenantId, slug], { tags: [customPagesCacheTag(tenantId)], revalidate: 300 })();
  return { page: cached.page ? { ...cached.page, updatedAt: new Date(cached.page.updatedAt) } : null, redirectTo: cached.redirectTo };
}

export type CustomNavItem = { id: string; label: string; href: string };
/** Uncached nav read (tests / editor): published custom pages flagged showInNav, in order, capped (NAV_ITEMS_MAX). Labels are plain strings (the renderer escapes). */
export async function readCustomNavItems(tenantId: string): Promise<CustomNavItem[]> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.customPage.findMany({ where: { tenantId, isPublished: true, showInNav: true }, orderBy: [{ navOrder: "asc" }, { createdAt: "asc" }], take: NAV_ITEMS_MAX, select: { id: true, slug: true, title: true, navLabel: true } });
    return rows.map((r) => ({ id: r.id, label: r.navLabel ?? r.title, href: customPagePath(r.slug) }));
  });
}
/** Storefront nav source (17.10 10.4): ONE cached read per tenant, tag `custom-pages:{t}` (revalidated by every create / rename / publish / unpublish / delete). Never throws. */
export async function getCustomNavItems(tenantId: string): Promise<CustomNavItem[]> {
  try {
    return await unstable_cache(() => readCustomNavItems(tenantId), ["storefront-custom-nav", tenantId], { tags: [customPagesCacheTag(tenantId)], revalidate: 300 })();
  } catch (e) {
    console.error("[storefront] custom nav read failed; none", e instanceof Error ? e.name : "error");
    return [];
  }
}

/** Sitemap rows: published pages only, bounded by the plan cap. */
export async function getCustomPagesForSitemap(tenantId: string): Promise<{ slug: string; updatedAt: Date }[]> {
  const cap = await getCustomPagesCap(tenantId);
  return withTenantContext(tenantId, (tx) => tx.customPage.findMany({ where: { tenantId, isPublished: true }, orderBy: { createdAt: "asc" }, take: Math.min(cap ?? 200, 200), select: { slug: true, updatedAt: true } }));
}

const escHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/**
 * 17.13 downgrade handling. Called after a tenant's plan changed (scheduled downgrade applied, super-admin plan change). When the new plan's cap is below the number of
 * PUBLISHED custom pages, the oldest `cap` stay published and the NEWEST excess pages are unpublished (content, drafts and history are untouched - they can be published
 * again after an upgrade). Writes one audit row and queues one owner email (NotificationOutbox, deduped per set of pages). Idempotent; never throws (best effort after the plan flip).
 */
export async function enforceCustomPagesCapAfterPlanChange(tenantId: string, actor: { id: string | null; name: string } = { id: null, name: "system:plan-change" }): Promise<{ unpublished: string[]; cap: number | null }> {
  try {
    const cap = await getCustomPagesCap(tenantId);
    if (cap === null) return { unpublished: [], cap };
    const res = await withTenantContext(tenantId, async (tx) => {
      await idLock(tx, tenantId);
      const pub = await tx.customPage.findMany({ where: { tenantId, isPublished: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, slug: true, title: true } });
      const excess = pub.slice(cap);
      if (excess.length === 0) return { excess, ownerEmail: null as string | null, tenantName: "" };
      await tx.customPage.updateMany({ where: { tenantId, id: { in: excess.map((e) => e.id) }, isPublished: true }, data: { isPublished: false } });
      const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { ownerEmail: true, name: true, plan: true } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId, action: AUDIT_ACTIONS.CUSTOM_PAGES_DOWNGRADE_UNPUBLISHED, targetType: "Tenant", targetId: tenantId,
          metadata: { cap, plan: t?.plan ?? null, count: excess.length, slugs: excess.map((e) => e.slug).slice(0, 20) },
        },
      });
      if (t?.ownerEmail) {
        const list = excess.slice(0, 20).map((e) => `<li>${escHtml(e.title)} (/p/${escHtml(e.slug)})</li>`).join("");
        await tx.notificationOutbox.upsert({
          where: { tenantId_dedupeKey: { tenantId, dedupeKey: `custom-pages-cap:${excess.map((e) => e.id).sort().join(",").slice(0, 150)}` } },
          create: {
            tenantId, kind: "legal_change_email", dedupeKey: `custom-pages-cap:${excess.map((e) => e.id).sort().join(",").slice(0, 150)}`, nextAttemptAt: new Date(),
            payload: {
              to: t.ownerEmail,
              subject: "Some of your custom pages were unpublished after your plan change",
              html: `<p>Your plan now allows ${cap} published custom page${cap === 1 ? "" : "s"}. These ${excess.length === 1 ? "page was" : "pages were"} unpublished (newest first):</p><ul>${list}</ul><p>Nothing was deleted. Upgrade your plan or unpublish other pages, then publish them again.</p>`,
            },
          },
          update: {},
        });
      }
      return { excess, ownerEmail: t?.ownerEmail ?? null, tenantName: t?.name ?? "" };
    });
    if (res.excess.length) { try { revalidateCustom(tenantId); } catch { /* outside a Next request (job): the 60 s cache TTL catches up */ } }
    return { unpublished: res.excess.map((e) => e.id), cap };
  } catch (e) {
    console.warn("[custom-pages] downgrade cap enforcement failed:", e instanceof Error ? e.name : "error");
    return { unpublished: [], cap: null };
  }
}
