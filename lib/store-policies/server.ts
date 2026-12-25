import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { EMPTY_POLICIES, isAnnouncementVariant, type StorePolicies } from "./shared";

// SF2: the tenant's shipping and policy settings. Tenant carries no RLS (it is the tenancy root), same as chrome-data's read.
// Perf: read through unstable_cache (60 s, tagged) so product, cart, checkout and order pages do not each pay a Neon round trip for
// rarely changing text; the settings route revalidates the tag on save, and React cache() dedupes within one render.
export function storePoliciesCacheTag(tenantId: string): string {
  return `store-policies:${tenantId}`;
}

async function readPolicies(tenantId: string): Promise<StorePolicies> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { deliveryLeadTime: true, minimumOrderAmount: true, shippingPolicy: true, returnsPolicy: true, returnWindowDays: true, customerCancelAfterPayment: true, holdNewReviews: true, country: true, taxId: true, legalName: true, legalAddress: true, dealerLicenceNo: true, dealerLicenceIssuer: true, dealerLicenceExpiry: true, announcementText: true, announcementLink: true, announcementEndsAt: true, announcementVariant: true, storeClosedMessage: true, privacyPolicy: true, termsPolicy: true },
  });
  if (!t) return EMPTY_POLICIES;
  return { ...t, announcementVariant: isAnnouncementVariant(t.announcementVariant) ? t.announcementVariant : null, minimumOrderAmount: t.minimumOrderAmount === null ? null : Number(t.minimumOrderAmount), dealerLicenceExpiry: t.dealerLicenceExpiry ? t.dealerLicenceExpiry.toISOString().slice(0, 10) : null, announcementEndsAt: t.announcementEndsAt ? t.announcementEndsAt.toISOString() : null };
}

export const getStorePolicies = cache(async (tenantId: string): Promise<StorePolicies> => {
  try {
    return await unstable_cache(() => readPolicies(tenantId), ["store-policies", tenantId], { tags: [storePoliciesCacheTag(tenantId)], revalidate: 60 })();
  } catch {
    try {
      return await readPolicies(tenantId); // no Next cache context (scripts, tests): read directly
    } catch (err) {
      console.error("[store-policies] read failed; rendering without policies", err instanceof Error ? err.name : "error");
      return EMPTY_POLICIES;
    }
  }
});

/** Uncached read for the dashboard settings form (always the stored truth). */
export const readStorePoliciesFresh = readPolicies;
