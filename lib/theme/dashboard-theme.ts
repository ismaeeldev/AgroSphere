import { revalidateTag, unstable_cache } from "next/cache";
import { withTenantContext } from "@/lib/auth-db";
import { getStorefrontTheme, isValidHexColor, type StorefrontTheme } from "@/lib/storefront/tenant-theme";
import { glassSurface, readableForeground, readableInkOnTint, readableInkOnDark } from "@/lib/theme/contrast";
import { getDarkModeVariant, getDarkModeVariantHex } from "@/lib/theme/oklch-dark-variant";

// Module 9.7 - the Dashboard's theme surface (mirrors Module 9.6's lib/storefront/tenant-theme.ts).
// A NULL color = inherit the Storefront (TenantTheme) value; DashboardTheme is a separate table.

export type DashboardThemeOverrides = {
  primaryColor: string | null;
  secondaryColor: string | null;
  accentColor: string | null;
};

export const NO_DASHBOARD_OVERRIDES: DashboardThemeOverrides = { primaryColor: null, secondaryColor: null, accentColor: null };

export function dashboardThemeCacheTag(tenantId: string): string {
  return `dashboard-theme:${tenantId}`;
}

/** Call after ANY DashboardTheme write. Same `{ expire: 0 }` semantics as the TenantTheme cache. */
export function invalidateDashboardThemeCache(tenantId: string): void {
  revalidateTag(dashboardThemeCacheTag(tenantId), { expire: 0 });
}

const clean = (v: unknown): string | null => (isValidHexColor(v) ? v : null);

export async function readDashboardThemeRow(tenantId: string): Promise<DashboardThemeOverrides> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.dashboardTheme.findUnique({
      where: { tenantId },
      select: { primaryColor: true, secondaryColor: true, accentColor: true },
    })
  );
  return row
    ? { primaryColor: clean(row.primaryColor), secondaryColor: clean(row.secondaryColor), accentColor: clean(row.accentColor) }
    : NO_DASHBOARD_OVERRIDES;
}

/** Cached read (the only Dashboard theme cache; tag-invalidated by the PATCH route). Never throws. */
export async function getDashboardTheme(tenantId: string): Promise<DashboardThemeOverrides> {
  try {
    return await unstable_cache(() => readDashboardThemeRow(tenantId), ["dashboard-theme", tenantId], {
      tags: [dashboardThemeCacheTag(tenantId)],
      revalidate: 300,
    })();
  } catch (err) {
    console.error("[dashboard] DashboardTheme read failed; inheriting Storefront theme", err);
    return NO_DASHBOARD_OVERRIDES;
  }
}

/**
 * The CSS for `<style id="dashboard-theme-override">`, or null when nothing needs overriding.
 * Resolution per field: DashboardTheme value -> else the Storefront's TenantTheme value (only when that
 * row exists) -> else nothing (the compiled Module 1.3 default cascades). The inherited Storefront
 * value is re-resolved on every render from the same tag-invalidated cache the Storefront reads, so it
 * can never drift from the Storefront. Light values are plain hex; the `.dark` block carries the
 * OKLCH-lightened variant of each emitted color (a flat hex under `:root` would otherwise beat the
 * platform's `.dark` token values: same specificity, later in the cascade).
 */
export function buildDashboardThemeCss(storefront: StorefrontTheme, dash: DashboardThemeOverrides): string | null {
  const inherit = (own: string | null, base: string) => own ?? (storefront.hasRow ? base : null);
  const resolved: [string, string | null][] = [
    ["--primary", inherit(dash.primaryColor, storefront.primaryColor)],
    ["--secondary", inherit(dash.secondaryColor, storefront.secondaryColor)],
    ["--accent", inherit(dash.accentColor, storefront.accentColor)],
  ];
  const set = resolved.filter((r): r is [string, string] => r[1] !== null);
  if (set.length === 0) return null;
  const ink = (k: string, v: string, dark: boolean) => (k === "--primary" ? `--primary-ink:${dark ? readableInkOnDark(v) : readableInkOnTint(v)};--primary-glass:${glassSurface(v)};` : "");
  const light = set.map(([k, v]) => `${k}:${v};${k}-foreground:${readableForeground(v)};${ink(k, v, false)}`).join("");
  const dark = set
    .map(([k, v]) => `${k}:${getDarkModeVariant(v)};${k}-foreground:${readableForeground(getDarkModeVariantHex(v))};${ink(k, getDarkModeVariantHex(v), true)}`)
    .join("");
  return `:root{${light}}.dark{${dark}}`;
}

export async function getDashboardThemeCss(tenantId: string): Promise<string | null> {
  const [storefront, dash] = await Promise.all([getStorefrontTheme(tenantId), getDashboardTheme(tenantId)]);
  return buildDashboardThemeCss(storefront, dash);
}
