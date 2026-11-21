import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { FarmerLockedPage } from "@/components/storefront/FarmerLockedPage";

// Officer profiles are part of Nearby Help: same gate order (visibility 404, then plan lock).
// R69: profile pages inherit the tenant's Nearby Help SEO settings (a plain tab title otherwise).
export async function generateMetadata() {
  const md = await buildPageMetadata("nearby-help");
  return { title: "Field officer", ...md };
}

export default async function Layout({ children }: { children: ReactNode }) {
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "hidden" || gate.state === "no_tenant") notFound();
  if (gate.state === "locked") return <FarmerLockedPage />;
  return children;
}
