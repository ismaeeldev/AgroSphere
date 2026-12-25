import { revalidateTag, unstable_cache } from "next/cache";
import { getTenantPageSections } from "@/lib/marketing-content";
import { withTenantContext } from "@/lib/auth-db";
import { isImageDecorative } from "@/lib/cms/style-schema";
import {
  HOME_LOCALE,
  HOME_PAGE_KEY,
  HOME_SECTION_DEFAULTS,
  HOME_SECTION_KEYS,
  STORE_NAME_TOKEN,
  type HomeSectionBodies,
  type HomeSectionKey,
} from "@/lib/storefront/home-content-defaults";

// Module 7.2 — the READ side of the Storefront Home page's tenant-owned SectionContent rows.
//
// Caching — SRS 5.10.2 (CMS/Theme Content Cache): SectionContent is read on every storefront render
// but changes only when the tenant saves CMS edits, so it is cached in Next.js's Data Cache via
// `unstable_cache`, TAGGED `section-content:{tenantId}`, and invalidated EXPLICITLY on save with
// `revalidateTag` — the same mechanism lib/storefront/tenant-theme.ts uses for TenantTheme. It is
// deliberately NOT Module 3.2's Upstash/TTL cache (lib/tenant-cache.ts): that one is SRS 5.10.1's
// tenant-RESOLUTION cache only. (7.2's master-guide originally said to reuse the Redis/TTL layer
// here; that conflicted with SRS 5.10.2 and was corrected — see PROJECT-STATE.md Section 6.)
//
// >>> MODULE 9 (CMS editor, SRS 3.10.2) — REQUIRED: every route handler / server action that writes
// >>> SectionContent (or PageConfig) for a tenant MUST, after the write commits, call
// >>>     invalidateHomeContentCache(tenantId)
// >>> i.e. `revalidateTag('section-content:' + tenantId, { expire: 0 })`. Without it the tenant's
// >>> edit is not visible until the `revalidate` safety net below lapses. Theme saves likewise call
// >>> invalidateTenantThemeCache(tenantId) from lib/storefront/tenant-theme.ts.
//
// `{ expire: 0 }` (not "max") because a tenant who just clicked Save must see the new content on
// the very next render, not one stale-while-revalidate render later; it works from both Route
// Handlers and Server Actions (`updateTag(tag)` is an equivalent alternative inside a Server
// Action). revalidateTag only works inside the Next.js server runtime — standalone scripts (e.g.
// prisma/seed/*) cannot call it and rely on the safety-net window instead.
//
// An EMPTY read is never cached (the loader throws a sentinel, which unstable_cache does not
// store), so a tenant rendered mid-provisioning cannot pin "no content" into the cache.

export const HOME_CONTENT_REVALIDATE_SECONDS = 300; // safety net for a missed invalidation only

export function homeContentCacheTag(tenantId: string): string {
  return `section-content:${tenantId}`;
}

/** Module 17 (17.17 s2.5): per-page tag (`section-content:{t}:{pageKey}`, `...:global`) carried ALONGSIDE the legacy tenant-wide tag by every SectionContent reader. */
export function pageContentCacheTag(tenantId: string, pageKey: string): string {
  return `section-content:${tenantId}:${pageKey}`;
}

/** Module 17 publishPage: narrow, stale-while-revalidate invalidation ('max', 17.17 s9.6) of the given page tags + extra tags; never the legacy tenant-wide tag. */
export function invalidatePageContentCache(tenantId: string, pageKeys: string[], extraTags: string[] = []): void {
  for (const k of pageKeys) revalidateTag(pageContentCacheTag(tenantId, k), "max");
  for (const t of extraTags) revalidateTag(t, "max");
}

/** Call after ANY SectionContent/PageConfig write for `tenantId` (Module 9). Server runtime only. */
export function invalidateHomeContentCache(tenantId: string): void {
  revalidateTag(homeContentCacheTag(tenantId), { expire: 0 });
}

/** The JSON-safe subset of a SectionContent row that is cached (no Dates). */
export type HomeSectionRow = {
  sectionKey: string;
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  isVisible: boolean;
  /** Module 9.6: render position among the page's blocks (SectionContent.order). */
  order: number;
  /** Module 17 layout columns, carried through unrendered (null = unset). */
  blockType?: string | null;
  variant?: string | null;
  label?: string | null;
  style?: unknown;
  deviceVisibility?: unknown;
};

async function readHomeSectionRows(tenantId: string): Promise<HomeSectionRow[]> {
  const rows = await getTenantPageSections(tenantId, HOME_PAGE_KEY, { includeHidden: true, locale: HOME_LOCALE });
  return rows.map((r) => ({
    sectionKey: r.sectionKey,
    headline: r.headline,
    subheadline: r.subheadline,
    body: r.body,
    imageUrl: r.imageUrl,
    imageAlt: r.imageAlt,
    isVisible: r.isVisible,
    order: r.order,
    blockType: r.blockType,
    variant: r.variant,
    label: r.label,
    style: r.style,
    deviceVisibility: r.deviceVisibility,
  }));
}

// Module 9.6 (SRS 3.10.2a) - PREVIEW read. Used ONLY when the request carries a valid
// agrosphere_preview_token for THIS tenant (lib/cms/preview-token.ts). Never cached: it returns the
// latest non-superseded row per section regardless of publishedAt, i.e. a pending draft wins over the
// live row. A normal visitor never reaches this function.
async function readPreviewHomeRows(tenantId: string): Promise<HomeSectionRow[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: { tenantId, pageKey: HOME_PAGE_KEY, locale: HOME_LOCALE, supersededAt: null },
      orderBy: { createdAt: "desc" },
    })
  );
  const picked = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!picked.has(r.sectionKey)) picked.set(r.sectionKey, r); // newest first
  return [...picked.values()].map((r) => ({
    sectionKey: r.sectionKey,
    headline: r.headline,
    subheadline: r.subheadline,
    body: r.body,
    imageUrl: r.imageUrl,
    imageAlt: r.imageAlt,
    isVisible: r.isVisible,
    order: r.order,
    blockType: r.blockType,
    variant: r.variant,
    label: r.label,
    style: r.style,
    deviceVisibility: r.deviceVisibility,
  }));
}

class EmptyHomeContentRead extends Error {}

export async function getHomeSectionRows(tenantId: string): Promise<HomeSectionRow[]> {
  try {
    return await unstable_cache(
      async () => {
        const rows = await readHomeSectionRows(tenantId);
        if (rows.length === 0) throw new EmptyHomeContentRead(); // never cache an empty read
        return rows;
      },
      ["storefront-home-sections", tenantId, HOME_PAGE_KEY, HOME_LOCALE],
      { tags: [homeContentCacheTag(tenantId), pageContentCacheTag(tenantId, HOME_PAGE_KEY)], revalidate: HOME_CONTENT_REVALIDATE_SECONDS }
    )();
  } catch (err) {
    if (err instanceof EmptyHomeContentRead) return [];
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Row → render-ready content. Every field is validated; a malformed field degrades to the global
// default for THAT field only (never the whole page, never a crash).

export type ResolvedSection<K extends HomeSectionKey> = {
  headline: string;
  subheadline: string;
  imageUrl: string | null;
  /** Alt text the owner wrote for the (own) image; null for default imagery and when none was written. */
  imageAlt: string | null;
  body: HomeSectionBodies[K];
  /** "tenant" = rendered from the tenant's own row; "default" = row missing → global default. */
  source: "tenant" | "default";
};

/** `null` = the tenant explicitly hid this section (isVisible=false) or emptied its list → omit. */
export type HomeContent = { [K in HomeSectionKey]: ResolvedSection<K> | null };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

/** Only root-relative paths or http(s) URLs — never `javascript:`/`data:`/protocol-relative. */
export function safeImageUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048) return null;
  const s = v.trim();
  if (s.length === 0) return null;
  // Browsers strip tab/CR/LF anywhere in a URL and treat "\" as "/": "/\evil.com" and "/<tab>/evil.com"
  // would otherwise become protocol-relative (off-site) URLs. Reject control chars and backslashes.
  if (/[\u0000-\u001f\u007f\\]/.test(s)) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s : null;
  } catch {
    return null;
  }
}

/** Validates a list of objects whose every key in `shape` must be a string. */
function strList<T extends Record<string, string>>(v: unknown, shape: T, max: number): T[] | null {
  if (!Array.isArray(v)) return null;
  const keys = Object.keys(shape) as (keyof T)[];
  const out: T[] = [];
  for (const item of v.slice(0, max)) {
    if (!isRecord(item)) return null;
    const parsed = {} as T;
    for (const k of keys) {
      const val = item[k as string];
      if (typeof val !== "string") return null;
      parsed[k] = val as T[keyof T];
    }
    out.push(parsed);
  }
  return out;
}

type BodyParser<K extends HomeSectionKey> = (raw: Record<string, unknown>, d: HomeSectionBodies[K]) => HomeSectionBodies[K];

const BODY_PARSERS: { [K in HomeSectionKey]: BodyParser<K> } = {
  hero: (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    primaryCtaLabel: str(raw.primaryCtaLabel, d.primaryCtaLabel) || d.primaryCtaLabel,
    secondaryCtaLabel: str(raw.secondaryCtaLabel, d.secondaryCtaLabel) || d.secondaryCtaLabel,
    badgeTitle: str(raw.badgeTitle, d.badgeTitle),
    badgeSubtitle: str(raw.badgeSubtitle, d.badgeSubtitle),
    stats: strList(raw.stats, { value: "", label: "" }, 2) ?? d.stats,
  }),
  "why-choose": (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    items: strList(raw.items, { icon: "", title: "", description: "" }, 5) ?? d.items,
  }),
  "crop-solutions": (raw, d) => ({
    highlight: str(raw.highlight, d.highlight),
    items: strList(raw.items, { icon: "", label: "" }, 6) ?? d.items,
  }),
  testimonials: (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    items:
      strList(
        raw.items,
        {
          name: "",
          role: "",
          location: "",
          problem: "",
          solution: "",
          quote: "",
          resultValue: "",
          resultLabel: "",
          product: "",
          tag: "",
        },
        10
      ) ?? d.items,
  }),
  "chat-faq": (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    assistantName: str(raw.assistantName, d.assistantName) || d.assistantName,
    welcomeMessage: str(raw.welcomeMessage, d.welcomeMessage) || d.welcomeMessage,
    items: strList(raw.items, { question: "", answer: "" }, 12) ?? d.items,
  }),
  newsletter: (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    trustLine: str(raw.trustLine, d.trustLine),
    placeholder: str(raw.placeholder, d.placeholder) || d.placeholder,
    buttonLabel: str(raw.buttonLabel, d.buttonLabel) || d.buttonLabel,
    finePrint: str(raw.finePrint, d.finePrint),
  }),
  contact: (raw, d) => ({
    eyebrow: str(raw.eyebrow, d.eyebrow),
    highlight: str(raw.highlight, d.highlight),
    formTitle: str(raw.formTitle, d.formTitle) || d.formTitle,
    details: strList(raw.details, { icon: "", title: "", value: "" }, 6) ?? d.details,
  }),
};

/** Sections whose list being EMPTY (a valid, tenant-saved `[]`) means "nothing to show" → omit. */
function hasRenderableItems(key: HomeSectionKey, body: HomeSectionBodies[HomeSectionKey]): boolean {
  if (key === "why-choose" || key === "crop-solutions" || key === "testimonials" || key === "chat-faq") {
    return (body as { items: unknown[] }).items.length > 0;
  }
  return true;
}

function parseBody<K extends HomeSectionKey>(key: K, raw: string | null, tenantId: string): HomeSectionBodies[K] {
  const d = HOME_SECTION_DEFAULTS[key].body;
  if (raw === null) return d;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) throw new Error("body is not a JSON object");
    return BODY_PARSERS[key](parsed, d);
  } catch (err) {
    console.warn(`[storefront] SectionContent home/${key} body malformed for tenant ${tenantId}; using default body`, err);
    return d;
  }
}

/** Replaces every `{{storeName}}` token, recursively through strings / arrays / objects. */
function withStoreName<T>(value: T, storeName: string): T {
  if (typeof value === "string") return value.split(STORE_NAME_TOKEN).join(storeName) as T;
  if (Array.isArray(value)) return value.map((v) => withStoreName(v, storeName)) as T;
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = withStoreName(v, storeName);
    return out as T;
  }
  return value;
}

function resolveSection<K extends HomeSectionKey>(
  key: K,
  row: HomeSectionRow | undefined,
  tenantId: string,
  storeName: string
): ResolvedSection<K> | null {
  const d = HOME_SECTION_DEFAULTS[key];
  let section: ResolvedSection<K>;
  if (!row) {
    // A genuinely missing row is a seed gap or a provisioning race — render the GLOBAL default
    // (never another tenant's content, never a blank band) and make the gap visible in logs.
    console.warn(`[storefront] SectionContent home/${key} missing for tenant ${tenantId}; rendering global default`);
    section = { headline: d.headline, subheadline: d.subheadline, imageUrl: d.imageUrl, imageAlt: null, body: d.body, source: "default" };
  } else {
    if (!row.isVisible) return null;
    section = {
      headline: row.headline?.trim() ? row.headline : d.headline,
      subheadline: row.subheadline ?? d.subheadline,
      imageUrl: row.imageUrl === null ? d.imageUrl : safeImageUrl(row.imageUrl) ?? d.imageUrl,
      imageAlt: row.imageUrl !== null && safeImageUrl(row.imageUrl) && row.imageAlt?.trim() && !isImageDecorative(row.style) ? row.imageAlt.trim().slice(0, 125) : null, // decorative renders alt=""
      body: parseBody(key, row.body, tenantId),
      source: "tenant",
    };
  }
  if (!hasRenderableItems(key, section.body)) return null;
  return withStoreName(section, storeName);
}

export function resolveHomeContent(rows: HomeSectionRow[], tenantId: string, storeName: string): HomeContent {
  const byKey = new Map(rows.map((r) => [r.sectionKey, r]));
  const out = {} as Record<HomeSectionKey, ResolvedSection<HomeSectionKey> | null>;
  for (const key of HOME_SECTION_KEYS) out[key] = resolveSection(key, byKey.get(key), tenantId, storeName);
  return out as HomeContent;
}

/**
 * The tenant's render-ready Home content. Never throws: a failed read (DB/RLS failure) logs and
 * renders every section from the global defaults rather than taking the storefront down.
 */
export type HomeRender = { content: HomeContent; order: Record<HomeSectionKey, number>; /** 17.7 / 17.8: stored style + deviceVisibility per section (only keys that have either set). */ layout: Partial<Record<HomeSectionKey, { style: unknown; deviceVisibility: unknown }>> };

export function resolveHomeLayout(rows: HomeSectionRow[]): HomeRender["layout"] {
  const out: HomeRender["layout"] = {};
  for (const r of rows) {
    if ((HOME_SECTION_KEYS as readonly string[]).includes(r.sectionKey) && (r.style != null || r.deviceVisibility != null)) out[r.sectionKey as HomeSectionKey] = { style: r.style ?? null, deviceVisibility: r.deviceVisibility ?? null };
  }
  return out;
}

/** Categories / Products are live-data blocks with fixed virtual slots between Hero (0) and WhyChoose (3). */
export const HOME_CATALOG_SLOTS = { categories: 1, products: 2 } as const;

export function resolveHomeOrder(rows: HomeSectionRow[]): Record<HomeSectionKey, number> {
  const byKey = new Map(rows.map((r) => [r.sectionKey, r]));
  const out = {} as Record<HomeSectionKey, number>;
  for (const key of HOME_SECTION_KEYS) out[key] = byKey.get(key)?.order ?? HOME_SECTION_DEFAULTS[key].order;
  return out;
}

/**
 * The tenant's render-ready Home content + each section's render order. Never throws: a failed read
 * (DB/RLS failure) logs and renders every section from the global defaults rather than taking the
 * storefront down. `preview` (a verified preview token for this tenant) reads drafts, uncached.
 */
export async function getHomeRender(tenantId: string, storeName: string, opts: { preview?: boolean } = {}): Promise<HomeRender> {
  let rows: HomeSectionRow[] = [];
  try {
    rows = opts.preview ? await readPreviewHomeRows(tenantId) : await getHomeSectionRows(tenantId);
  } catch (err) {
    console.error(`[storefront] SectionContent read failed for tenant ${tenantId}; rendering global defaults`, err);
  }
  return { content: resolveHomeContent(rows, tenantId, storeName), order: resolveHomeOrder(rows), layout: resolveHomeLayout(rows) };
}

export async function getHomeContent(tenantId: string, storeName: string): Promise<HomeContent> {
  return (await getHomeRender(tenantId, storeName)).content;
}
