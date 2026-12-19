import { withTenantContext } from "@/lib/auth-db";
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { purgeCaseStudyImages } from "@/lib/case-studies/service";
import { releasableUrls } from "./image-references";
import { StaleEditError, assertFresh, versionOfDate } from "./concurrency";
import { invalidateTenantThemeCache, DEFAULT_STOREFRONT_THEME } from "@/lib/storefront/tenant-theme";
import { invalidateHomeContentCache } from "@/lib/storefront/home-content";
import { isFontValue } from "@/lib/theme/font-options";
import {
  META_DESCRIPTION_MAX,
  META_TITLE_MAX,
  TOGGLEABLE_PAGE_KEYS,
  isHexColor,
  isSafeImageUrl,
  
  isToggleablePageKey,
  SETTINGS_PAGE_KEYS,
  type PageConfigDTO,
  type PageKey,
} from "./shared";

// Module 9.6 - TenantTheme (SRS 3.10.1) and PageConfig (SRS 3.10.3 + 3.10.4) writers.

export interface ThemeDTO {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  /** M4: separate heading face; null = headings follow fontFamily. `undefined` on input = leave as stored. */
  headingFontFamily?: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
}

const DEFAULTS: ThemeDTO = {
  primaryColor: DEFAULT_STOREFRONT_THEME.primaryColor,
  secondaryColor: DEFAULT_STOREFRONT_THEME.secondaryColor,
  accentColor: DEFAULT_STOREFRONT_THEME.accentColor,
  fontFamily: DEFAULT_STOREFRONT_THEME.fontFamily,
  headingFontFamily: null,
  logoUrl: null,
  faviconUrl: null,
};

export async function readTheme(tenantId: string): Promise<{ theme: ThemeDTO; hasRow: boolean; version: string }> {
  const row = await withTenantContext(tenantId, (tx) => tx.tenantTheme.findUnique({ where: { tenantId } }));
  if (!row) return { theme: DEFAULTS, hasRow: false, version: versionOfDate(null) };
  return {
    hasRow: true,
    version: versionOfDate(row.updatedAt),
    theme: {
      primaryColor: row.primaryColor,
      secondaryColor: row.secondaryColor,
      accentColor: row.accentColor,
      fontFamily: row.fontFamily,
      headingFontFamily: row.headingFontFamily ?? null,
      logoUrl: row.logoUrl,
      faviconUrl: row.faviconUrl,
    },
  };
}

export type ThemeParse = { ok: true; theme: ThemeDTO } | { ok: false; errors: Record<string, string> };

export function parseThemeInput(input: unknown, tenantId?: string): ThemeParse {
  const errors: Record<string, string> = {};
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const colors = ["primaryColor", "secondaryColor", "accentColor"] as const;
  const out: Partial<ThemeDTO> = {};
  for (const k of colors) {
    if (!isHexColor(raw[k])) errors[k] = "Invalid hex code";
    else out[k] = (raw[k] as string).toUpperCase();
  }
  if (!isFontValue(raw.fontFamily)) errors.fontFamily = "Pick one of the listed fonts.";
  else out.fontFamily = raw.fontFamily;
  if (raw.headingFontFamily === null || raw.headingFontFamily === "") out.headingFontFamily = null;
  else if (raw.headingFontFamily !== undefined) {
    if (!isFontValue(raw.headingFontFamily)) errors.headingFontFamily = "Pick one of the listed fonts.";
    else out.headingFontFamily = raw.headingFontFamily;
  }
  for (const k of ["logoUrl", "faviconUrl"] as const) {
    const v = raw[k];
    if (v === null || v === undefined || v === "") out[k] = null;
    else if (!isSafeImageUrl(v) || v.startsWith("/") || (tenantId && !isTenantImageUrl(v, tenantId))) errors[k] = "Upload an image to use here.";
    else out[k] = v as string;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, theme: out as ThemeDTO };
}

export async function saveTheme(tenantId: string, theme: ThemeDTO, expectedVersion?: unknown): Promise<{ theme: ThemeDTO; version: string }> {
  const customized =
    theme.primaryColor.toUpperCase() !== DEFAULTS.primaryColor ||
    theme.secondaryColor.toUpperCase() !== DEFAULTS.secondaryColor ||
    theme.accentColor.toUpperCase() !== DEFAULTS.accentColor ||
    theme.fontFamily !== DEFAULTS.fontFamily ||
    (theme.headingFontFamily ?? null) !== null ||
    theme.logoUrl !== null ||
    theme.faviconUrl !== null;
  let replaced: string[] = [];
  let newVersion = "none";
  await withTenantContext(tenantId, async (tx) => {
    const before = await tx.tenantTheme.findUnique({ where: { tenantId }, select: { logoUrl: true, faviconUrl: true, updatedAt: true } });
    assertFresh(expectedVersion, versionOfDate(before?.updatedAt)); // 409 stale_edit when someone else saved since this editor loaded
    const saved = await tx.tenantTheme.upsert({
      where: { tenantId },
      create: { tenantId, ...theme, customizedAt: customized ? new Date() : null },
      update: { ...theme, customizedAt: customized ? new Date() : null },
    });
    // A replaced or removed logo / favicon is no longer referenced: give its bytes back (the file is destroyed after commit).
    replaced = await releasableUrls(tx, tenantId, removedUrls([before?.logoUrl, before?.faviconUrl], [theme.logoUrl, theme.faviconUrl]));
    await releaseAssetsTx(tx, tenantId, replaced);
    newVersion = versionOfDate(saved.updatedAt);
  });
  if (replaced.length) void purgeCaseStudyImages(tenantId, replaced).catch(() => undefined);
  // BINDING (PROJECT-STATE, Module 7.2): every TenantTheme write invalidates the theme cache.
  invalidateTenantThemeCache(tenantId);
  return { theme: { ...theme, headingFontFamily: theme.headingFontFamily === undefined ? undefined : theme.headingFontFamily }, version: newVersion };
}

// ---------------------------------------------------------------------------------------------
// PageConfig: ONE row per (tenant, pageKey) for BOTH isEnabled and the SEO fields.

function toDTO(pageKey: PageKey, row: { isEnabled: boolean; metaTitle: string | null; metaDescription: string | null; ogImage: string | null; updatedAt?: Date } | undefined): PageConfigDTO {
  return {
    pageKey,
    version: versionOfDate(row?.updatedAt),
    isEnabled: row?.isEnabled ?? true,
    metaTitle: row?.metaTitle ?? "",
    metaDescription: row?.metaDescription ?? "",
    ogImage: row?.ogImage ?? null,
  };
}

export async function listPageConfigs(tenantId: string): Promise<PageConfigDTO[]> {
  const rows = await withTenantContext(tenantId, (tx) => tx.pageConfig.findMany({ where: { tenantId } }));
  return SETTINGS_PAGE_KEYS.map((k) => toDTO(k, rows.find((r) => r.pageKey === k)));
}

export async function setPageEnabled(tenantId: string, pageKey: string, isEnabled: boolean, expectedVersion?: unknown): Promise<PageConfigDTO | null> {
  // Structurally mandatory pages can never be toggled - rejected here AND by a DB CHECK constraint.
  if (!isToggleablePageKey(pageKey)) return null;
  const guarded = expectedVersion !== undefined && expectedVersion !== null;
  const row = await withTenantContext(tenantId, async (tx) => {
    if (!guarded) {
      return tx.pageConfig.upsert({ where: { tenantId_pageKey: { tenantId, pageKey } }, create: { tenantId, pageKey, isEnabled }, update: { isEnabled } });
    }
    // Atomic stale check (17.11 gap 3): the version test and the write are ONE compare-and-set, so two concurrent toggles that loaded the same
    // version cannot both win (a read-then-write check would pass for both under READ COMMITTED). Existing row: UPDATE ... WHERE updatedAt = the
    // version just read; 0 rows = someone changed it first. Missing row ("none"): the create hits the unique key for the loser.
    const before = await tx.pageConfig.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey } }, select: { updatedAt: true } });
    assertFresh(expectedVersion, versionOfDate(before?.updatedAt));
    if (before) {
      const n = await tx.pageConfig.updateMany({ where: { tenantId, pageKey, updatedAt: before.updatedAt }, data: { isEnabled } });
      if (n.count === 0) throw new StaleEditError();
    } else {
      try {
        await tx.$executeRaw`SAVEPOINT m4_vis`;
        await tx.pageConfig.create({ data: { tenantId, pageKey, isEnabled } });
      } catch (err) {
        if ((err as { code?: string })?.code === "P2002") {
          await tx.$executeRaw`ROLLBACK TO SAVEPOINT m4_vis`;
          throw new StaleEditError();
        }
        throw err;
      }
    }
    return tx.pageConfig.findUniqueOrThrow({ where: { tenantId_pageKey: { tenantId, pageKey } } });
  });
  invalidateHomeContentCache(tenantId); // PageConfig shares the section-content cache tag
  return toDTO(pageKey, row);
}

export type SeoParse =
  | { ok: true; metaTitle: string | null; metaDescription: string | null; ogImage: string | null }
  | { ok: false; errors: Record<string, string> };

export function parseSeoInput(input: unknown, tenantId?: string): SeoParse {
  const errors: Record<string, string> = {};
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number, key: string) => {
    if (v === undefined || v === null) return null;
    if (typeof v !== "string") {
      errors[key] = "Invalid value.";
      return null;
    }
    if (v.length > max) {
      errors[key] = `Keep this under ${max} characters.`;
      return null;
    }
    return v.trim() === "" ? null : v;
  };
  const metaTitle = str(raw.metaTitle, META_TITLE_MAX, "metaTitle");
  const metaDescription = str(raw.metaDescription, META_DESCRIPTION_MAX, "metaDescription");
  let ogImage: string | null = null;
  if (raw.ogImage !== null && raw.ogImage !== undefined && raw.ogImage !== "") {
    if (!isSafeImageUrl(raw.ogImage) || (tenantId && !isTenantImageUrl(raw.ogImage as string, tenantId))) errors.ogImage = "Upload an image to use here.";
    else ogImage = raw.ogImage as string;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, metaTitle, metaDescription, ogImage };
}

export async function saveSeo(
  tenantId: string,
  pageKey: PageKey,
  seo: { metaTitle: string | null; metaDescription: string | null; ogImage: string | null },
  expectedVersion?: unknown
): Promise<PageConfigDTO> {
  let replaced: string[] = [];
  const row = await withTenantContext(tenantId, async (tx) => {
    const before = await tx.pageConfig.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey } }, select: { ogImage: true, updatedAt: true } });
    assertFresh(expectedVersion, versionOfDate(before?.updatedAt)); // 409 stale_edit when someone else saved this page's SEO since it was loaded
    const saved = await tx.pageConfig.upsert({
      where: { tenantId_pageKey: { tenantId, pageKey } },
      create: { tenantId, pageKey, ...seo },
      update: seo,
    });
    // A replaced / removed social image is given back to the quota and destroyed, unless something else still uses it.
    replaced = await releasableUrls(tx, tenantId, removedUrls([before?.ogImage], [saved.ogImage]));
    await releaseAssetsTx(tx, tenantId, replaced);
    return saved;
  });
  if (replaced.length) void purgeCaseStudyImages(tenantId, replaced).catch(() => undefined);
  invalidateHomeContentCache(tenantId);
  return toDTO(pageKey, row);
}

export { TOGGLEABLE_PAGE_KEYS };
