import type { ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { FarmerLockedPage } from "@/components/storefront/FarmerLockedPage";

// Module 11.3 - the dedicated /diagnose route (the exact URL Module 4.3's Features page links to). The ONLY gate is
// plan tier (Business): there is no per-tenant on/off switch for diagnosis. Non-Business stores get the project's
// farmer-facing locked page; an unknown host gets the tenant-aware 404.
export const metadata: Metadata = { title: "Diagnose a crop problem", description: "Upload a photo of an affected plant for a quick, AI-assisted diagnosis." };

export default async function Layout({ children }: { children: ReactNode }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;
  if (resolved.tenant.plan !== "business") return <FarmerLockedPage />;
  return children;
}
