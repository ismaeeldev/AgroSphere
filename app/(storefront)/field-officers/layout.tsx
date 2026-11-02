import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { FarmerLockedPage } from "@/components/storefront/FarmerLockedPage";

// Officer profiles are part of Nearby Help: same gate order (visibility 404, then plan lock).
export default async function Layout({ children }: { children: ReactNode }) {
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "hidden") notFound();
  if (gate.state === "locked") return <FarmerLockedPage />;
  return children;
}
