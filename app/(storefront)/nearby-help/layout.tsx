import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { FarmerLockedPage } from "@/components/storefront/FarmerLockedPage";

// Module 9.6 visibility 404 FIRST, Module 10.3 Standard+ plan gate SECOND (resolveNearbyHelpGate), in one
// place so the order is deterministic. A segment layout so it also covers client-side navigation.
export async function generateMetadata() {
  return buildPageMetadata("nearby-help");
}

export default async function Layout({ children }: { children: ReactNode }) {
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "hidden" || gate.state === "no_tenant") notFound();
  if (gate.state === "locked") return <FarmerLockedPage />;
  return children;
}
