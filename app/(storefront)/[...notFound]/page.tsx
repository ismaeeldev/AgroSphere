import { notFound } from "next/navigation";

// Module 7.1 — catch-all for paths no other route matches, so an unknown URL on a tenant
// subdomain renders app/(storefront)/not-found.tsx INSIDE the storefront layout (tenant chrome +
// access check) instead of Next's bare root 404. Every real route (storefront, marketing,
// dashboard, platform, api, tenant-suspended/not-found rewrites) is more specific and wins.
// On the root domain / platform host the layout itself 404s first (no tenant), as before.
export default function StorefrontCatchAll() {
  notFound();
}
