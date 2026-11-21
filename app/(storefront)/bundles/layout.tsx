import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";

// Module 12.3 - Bundles are Standard+. Unknown host or a store whose plan lacks the feature -> tenant-aware 404.
export default async function Layout({ children }: { children: ReactNode }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;
  // R-12.3-3: a sub-Standard store never exposes bundles, list or detail - the standard not-found treatment.
  if (resolved.tenant.plan === "startup") notFound();
  return children;
}
