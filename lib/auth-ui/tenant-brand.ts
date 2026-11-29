import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { getDashboardThemeCss } from "@/lib/theme/dashboard-theme";

// What the tenant-aware auth screens may show to an UNAUTHENTICATED visitor: the store's own public brand (name, logo, colours),
// all of which the public storefront already exposes. The tenant comes only from the trusted x-tenant-id header set by proxy.ts.

export type TenantAuthBrand = { name: string; logoUrl: string | null; themeCss: string | null; initial: string };

/** Mirrors the CSP img-src allow-list (self + the existing Cloudinary host): any other origin would only be blocked, so it is never rendered. */
export function logoSrcAllowed(src: string | null | undefined): src is string {
  if (!src) return false;
  try {
    return new URL(src).hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

export function brandInitial(name: string): string {
  const m = name.trim().match(/[\p{L}\p{N}]/u);
  return (m?.[0] ?? "A").toUpperCase();
}

export async function getTenantAuthBrand(): Promise<TenantAuthBrand> {
  const fallback: TenantAuthBrand = { name: "AgroSphere", logoUrl: null, themeCss: null, initial: "A" };
  try {
    const tenantId = (await headers()).get("x-tenant-id");
    if (!tenantId) return fallback;
    const [row, theme, themeCss] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      getStorefrontTheme(tenantId),
      getDashboardThemeCss(tenantId),
    ]);
    const name = row?.name?.trim() || "AgroSphere";
    return { name, logoUrl: logoSrcAllowed(theme.logoUrl) ? theme.logoUrl : null, themeCss, initial: brandInitial(name) };
  } catch (err) {
    console.error("[auth] tenant brand read failed; neutral AgroSphere brand", err);
    return fallback;
  }
}
