import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontBundle } from "@/lib/bundles/server";

// SF1: real HTTP 404 for an unknown/inactive/foreign bundle (see products/[id]/layout.tsx for why it lives in a layout).
export default async function BundleIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return children;
  const { id } = await params;
  if (!(await getStorefrontBundle(resolved.tenant.tenantId, id))) notFound();
  return children;
}
