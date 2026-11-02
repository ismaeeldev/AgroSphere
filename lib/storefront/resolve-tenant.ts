import { cache } from "react";
import { headers } from "next/headers";
import { getCachedTenant, type CachedTenant } from "@/lib/tenant-cache";

// Module 7.1 — the Storefront's single per-request tenant resolution. proxy.ts already resolved
// the subdomain (SRS 5.1.1 steps 4-7) and passed it down as `x-tenant-subdomain` (only proxy.ts
// ever sets that header — sanitizedHeaders() strips any client-supplied copy). The layout
// re-resolves the tenant RECORD itself via Module 3.2's getCachedTenant rather than trusting
// proxy's x-tenant-id (SRS 5.1.5 defense-in-depth), and React's cache() dedupes the call between
// the layout and its generateMetadata within one request.

export type StorefrontTenantResolution =
  | { kind: "not_found" }
  | { kind: "blocked" }
  | { kind: "active"; tenant: CachedTenant; subdomain: string };

/**
 * "blocked" covers SRS 2.2.3's two access-block states — `status === "suspended"` and the
 * soft-delete window (`deletedAt IS NOT NULL`, surfaced as `isDeleted`) — and, deliberately, any
 * other non-`active` status (pending / rejected / cancelled): none of those has a storefront a
 * farmer should be able to browse, and proxy.ts only blocks `suspended`.
 */
export function classifyStorefrontTenant(tenant: CachedTenant | null): "not_found" | "blocked" | "active" {
  if (!tenant) return "not_found";
  if (tenant.status === "suspended" || tenant.isDeleted) return "blocked";
  if (tenant.status !== "active") return "blocked";
  return "active";
}

export const resolveStorefrontTenant = cache(async (): Promise<StorefrontTenantResolution> => {
  const subdomain = (await headers()).get("x-tenant-subdomain");
  // No tenant subdomain at all: the request reached a Storefront route on the root domain or the
  // platform host. There is no storefront there — 404, never an unbranded/half-tenanted page.
  // (An UNREGISTERED subdomain never gets this far: proxy.ts step 5 rewrites it to
  // /tenant-not-found, outside this route group.)
  if (!subdomain) return { kind: "not_found" };

  const tenant = await getCachedTenant(subdomain);
  const kind = classifyStorefrontTenant(tenant);
  if (kind === "active" && tenant) return { kind, tenant, subdomain };
  return { kind: kind === "active" ? "not_found" : kind };
});
