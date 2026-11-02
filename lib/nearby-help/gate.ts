import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPageConfigMap } from "@/lib/storefront/page-config";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import type { PlanTier } from "@/lib/plans";

// Module 10.3 - the resolved gate order for the whole Nearby Help tree (UI Reference "Gate precedence"):
//   (1) 9.6 Page Visibility toggle  -> "hidden"  (404)
//   (2) Standard+ plan gate         -> "locked"  (farmer-facing locked Card)
//   (3) geolocation                 -> client side only, after the page has decided to render
// The three outcomes are mutually exclusive. Page layouts call this; the API routes use it too.
export type NearbyHelpGate =
  | { state: "no_tenant" }
  | { state: "hidden" }
  | { state: "locked" }
  | { state: "open"; tenantId: string; tenantName: string; supportEmail: string | null };

export function planMeetsStandard(plan: PlanTier): boolean {
  return plan === "standard" || plan === "business";
}

export async function resolveNearbyHelpGate(): Promise<NearbyHelpGate> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return { state: "no_tenant" };
  const { tenantId, plan } = resolved.tenant;
  const map = await getPageConfigMap(tenantId);
  if (map["nearby-help"]?.isEnabled === false) return { state: "hidden" };
  if (!planMeetsStandard(plan as PlanTier)) return { state: "locked" };
  const chrome = await getStorefrontChromeData(tenantId);
  return { state: "open", tenantId, tenantName: chrome.tenantName, supportEmail: chrome.support.email?.trim() || null };
}
