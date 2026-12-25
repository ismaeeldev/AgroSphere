import { revalidateTag, unstable_cache } from "next/cache";
import { withTenantContext } from "@/lib/auth-db";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { glassSurface, readableForeground, readableInkOnTint } from "@/lib/theme/contrast";

// NOTE (dark mode): the tenant override emitted from this theme is a light-palette :root block with NO `.dark`
// counterpart. That is deliberate for now because nothing in the app ever sets the `.dark` class on <html> (only
// ToastProvider reads it). If a dark-mode toggle is added, derive and emit a matching `.dark { ... }` block here
// (readableForeground / readableInkOnTint from lib/theme/contrast against a dark surface) or tenant colors will stay light.

// Module 7.1 — the Storefront's READ side of TenantTheme (Module 9.6 builds the writer). Cached
// per SRS 5.10.2 ("TenantTheme ... read on every storefront page render but change only when a
// tenant explicitly saves CMS edits ... cached via revalidateTag keyed by tenantId") in Next.js's
// Data Cache, tagged `tenant-theme:{tenantId}` — NOT the Upstash/TTL tenant-resolution cache
// (SRS 5.10.1, lib/tenant-cache.ts).
//
// >>> MODULE 9.6 (theme editor) — REQUIRED: after a TenantTheme write commits, call
// >>>     invalidateTenantThemeCache(tenantId)
// >>> i.e. `revalidateTag('tenant-theme:' + tenantId, { expire: 0 })`, so the very next render
// >>> picks the new theme up. (`{ expire: 0 }`, not "max": "max" is stale-while-revalidate in
// >>> Next 16 and would serve the OLD theme for one more render after Save.) The `revalidate`
// >>> window below is only a safety net for a missed invalidation, not the freshness mechanism.

export type StorefrontTheme = {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  /** M4: heading face, or null = headings follow fontFamily. */
  headingFontFamily: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  /** Module 9.6: false = the tenant has no TenantTheme row (never edited) -> NO override tag is emitted. */
  hasRow: boolean;
};

// Mirrors TenantTheme's column defaults (prisma/schema.prisma) and SRS 3.10.1's default seed
// palette — this IS the current AgroSphere storefront's palette, so a tenant with no TenantTheme
// row renders identically to the pre-migration single-tenant site.
export const DEFAULT_STOREFRONT_THEME: StorefrontTheme = {
  primaryColor: "#1B5E20",
  secondaryColor: "#4CAF50",
  accentColor: "#C9A227",
  fontFamily: "geist-sans",
  headingFontFamily: null,
  logoUrl: null,
  faviconUrl: null,
  hasRow: false,
};

export function tenantThemeCacheTag(tenantId: string): string {
  return `tenant-theme:${tenantId}`;
}

/** Call after ANY TenantTheme write for `tenantId` (Module 9.6). Server runtime only. */
export function invalidateTenantThemeCache(tenantId: string): void {
  revalidateTag(tenantThemeCacheTag(tenantId), { expire: 0 });
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

// Only http(s) URLs (Cloudinary, per Module 9.6) — never `javascript:`/`data:` or a relative path
// that could resolve somewhere unexpected on the tenant's own host.
function isSafeLogoUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Per-field validation with per-field fallback: one malformed column (DB CHECK constraint
 * notwithstanding — never trust a value that ends up inside CSS) degrades only that field to the
 * platform default, never the whole theme and never the page render.
 */
export function resolveStorefrontTheme(
  row: Partial<Record<Exclude<keyof StorefrontTheme, "hasRow">, unknown>> | null | undefined
): StorefrontTheme {
  if (!row) return DEFAULT_STOREFRONT_THEME;
  return {
    primaryColor: isValidHexColor(row.primaryColor) ? row.primaryColor : DEFAULT_STOREFRONT_THEME.primaryColor,
    secondaryColor: isValidHexColor(row.secondaryColor) ? row.secondaryColor : DEFAULT_STOREFRONT_THEME.secondaryColor,
    accentColor: isValidHexColor(row.accentColor) ? row.accentColor : DEFAULT_STOREFRONT_THEME.accentColor,
    fontFamily: typeof row.fontFamily === "string" && row.fontFamily ? row.fontFamily : DEFAULT_STOREFRONT_THEME.fontFamily,
    headingFontFamily: typeof row.headingFontFamily === "string" && row.headingFontFamily ? row.headingFontFamily : null,
    logoUrl: isSafeLogoUrl(row.logoUrl) ? row.logoUrl : null,
    faviconUrl: isSafeLogoUrl(row.faviconUrl) ? row.faviconUrl : null,
    hasRow: true,
  };
}

async function readTenantThemeRow(tenantId: string) {
  return withTenantContext(tenantId, (tx) =>
    tx.tenantTheme.findUnique({
      where: { tenantId },
      select: { primaryColor: true, secondaryColor: true, accentColor: true, fontFamily: true, headingFontFamily: true, logoUrl: true, faviconUrl: true },
    })
  );
}

/**
 * The tenant's resolved Storefront theme. Never throws: a failed read (DB unavailable, RLS
 * misconfiguration) logs and falls back to the platform defaults so the storefront still renders.
 */
export async function getStorefrontTheme(tenantId: string): Promise<StorefrontTheme> {
  try {
    // Editor canvas (17.3 step 2): read fresh, never touch the Data Cache. Visitors keep the cached path unchanged.
    const row = (await isEditModeFor(tenantId))
      ? await readTenantThemeRow(tenantId)
      : await unstable_cache(() => readTenantThemeRow(tenantId), ["storefront-theme", tenantId], {
          tags: [tenantThemeCacheTag(tenantId)],
          revalidate: 300,
        })();
    return resolveStorefrontTheme(row);
  } catch (err) {
    console.error("[storefront] TenantTheme read failed; rendering platform defaults", err);
    return DEFAULT_STOREFRONT_THEME;
  }
}

/**
 * Inline custom properties on the Storefront layout's root element. Module 9.6 moved brand colors to
 * the document-level override (buildThemeOverrideCss below), which redefines the REAL
 * --primary/--secondary/--accent tokens, so every Tailwind token class (bg-primary, text-secondary,
 * bg-primary-glass, bg-primary-mid ...) follows the tenant with no per-component wiring. The only
 * remaining wrapper-level variable is the focus ring, which ThemeGuideline.md 2.3 derives from the
 * tenant's secondary color (otherwise every storefront's ring-ring stayed platform green).
 */
export function storefrontThemeCssVars(_theme: StorefrontTheme): Record<string, string> {
  void _theme;
  return { "--ring": "var(--primary-ink)" };
}

/**
 * Module 9.6 step 2a - THE runtime theme-override mechanism (the pattern Module 9.7 mirrors for the
 * Dashboard). Returns the CSS text for `<style id="tenant-theme-override">`, or null when the tenant
 * has no TenantTheme row (then NOTHING is rendered and the compiled Module 1.3 defaults apply, so a
 * never-edited tenant looks identical to the platform design).
 *
 * Colors are emitted as the tenant's plain HEX strings (never converted to OKLCH). The tag is
 * server-rendered by app/(storefront)/layout.tsx; the compiled Tailwind <link> sits in <head> and the
 * tag follows it in document order, so equal-specificity `:root` wins by cascade order.
 * `fontCss` is the resolved font-family (lib/theme/fonts.ts) or null for the platform stack.
 */
export function buildThemeOverrideCss(theme: StorefrontTheme, fontCss: string | null, headingCss: string | null = null): string | null {
  if (!theme.hasRow) return null;
  const fg = readableForeground;
  let css = `:root{--primary:${theme.primaryColor};--primary-foreground:${fg(theme.primaryColor)};--primary-ink:${readableInkOnTint(theme.primaryColor)};--primary-glass:${glassSurface(theme.primaryColor)};--secondary:${theme.secondaryColor};--secondary-foreground:${fg(theme.secondaryColor)};--accent:${theme.accentColor};--accent-foreground:${fg(theme.accentColor)};}`;
  if (fontCss) {
    css += `html,body,h1,h2,h3,h4,.font-heading{font-family:${fontCss};}`;
  }
  // M4: the heading face is emitted ONLY when the tenant set one; it follows the body rule so equal specificity lets it win for headings.
  if (headingCss) css += `h1,h2,h3,h4,.font-heading{font-family:${headingCss};}`;
  return css;
}
