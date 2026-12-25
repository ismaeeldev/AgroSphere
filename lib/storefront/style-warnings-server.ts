// Server helper for the editor / preview-publish accessibility check: loads the tenant's theme and resolves token + "auto" colours before computing warnings.
import { computeResolvedStyleWarnings, type ThemeColors } from "@/lib/cms/style-resolve";
import type { StyleWarning } from "@/lib/cms/style-schema";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";

/** `deps.getTheme` lets tests inject a theme (default: the tenant's stored / platform-default theme). */
export async function computeTenantStyleWarnings(
  tenantId: string,
  style: unknown,
  ctx: { avgColor?: string | null } = {},
  deps: { getTheme?: (tenantId: string) => Promise<ThemeColors> } = {}
): Promise<StyleWarning[]> {
  const theme = await (deps.getTheme ?? getStorefrontTheme)(tenantId);
  return computeResolvedStyleWarnings(style, theme, ctx);
}
