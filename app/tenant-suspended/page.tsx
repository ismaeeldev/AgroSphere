import type { Metadata } from "next";
import { SuspendedStoreBlock } from "@/components/storefront/SuspendedStoreBlock";

// Rendered via proxy.ts's rewrite for a suspended tenant's non-exempt path (SRS 5.1.1 step 6 /
// SRS 2.2.3). Deliberately applies NO tenant branding/theme — a suspended tenant's own custom
// colors/logo are never rendered here, since surfacing a suspended tenant's branding on an error
// page could look like the TENANT chose to go offline, when suspension is a platform-level action.
//
// Module 7.1: now renders the SAME shared block page app/(storefront)/layout.tsx renders for a
// soft-deleted (or otherwise non-active) tenant, so a farmer sees one consistent message whichever
// layer caught the block.
export const metadata: Metadata = {
  title: "Store unavailable",
  robots: { index: false, follow: false },
};

export default function TenantSuspendedPage() {
  return <SuspendedStoreBlock />;
}
