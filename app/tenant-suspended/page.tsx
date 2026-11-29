import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { SuspendedStoreBlock } from "@/components/storefront/SuspendedStoreBlock";
import { prisma } from "@/lib/prisma";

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

export default async function TenantSuspendedPage() {
  // Only a boolean ("suspended for billing?") is derived from tenant data; nothing about the tenant is rendered.
  let billing = false;
  try {
    const tenantId = (await headers()).get("x-tenant-id");
    if (tenantId) {
      const t = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { status: true, suspensionReason: true, deletedAt: true },
      });
      billing = !!t && t.status === "suspended" && t.suspensionReason === "billing" && t.deletedAt === null;
    }
  } catch {
    billing = false;
  }
  return (
    <SuspendedStoreBlock
      footer={
        billing ? (
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            Store owner?{" "}
            <Link href="/dashboard/billing" prefetch={false} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-2">
              Sign in to resolve billing
            </Link>
          </p>
        ) : null
      }
    />
  );
}
