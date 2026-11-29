import type { MetadataRoute } from "next";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { buildPlatformManifest, buildStorefrontManifest } from "@/lib/storefront/manifest";

// SF-C: per-host web app manifest. A tenant storefront gets ITS OWN name, brand colour and (when uploaded) its own Cloudinary
// logo/favicon, read through the same tag-expired caches as the page chrome (so a branding save shows on the next request).
// Non-tenant hosts (marketing, dashboard, super-admin) get the platform's.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  try {
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind === "active") {
      const [{ tenantName }, theme] = await Promise.all([getStorefrontChromeData(resolved.tenant.tenantId), getStorefrontTheme(resolved.tenant.tenantId)]);
      return buildStorefrontManifest({ tenantName, primaryColor: theme.primaryColor, logoUrl: theme.logoUrl, faviconUrl: theme.faviconUrl });
    }
  } catch {
    /* fall through to the platform manifest */
  }
  return buildPlatformManifest();
}
