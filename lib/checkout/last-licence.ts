import { withTenantContext } from "@/lib/auth-db";
import { dealerLicenceExpired } from "@/lib/store-policies/dealer-licence";

// F-1009: the farmer should not retype the same applicator licence for every restricted order. The checkout page is pre-filled from the licence on this customer's
// most recent order that carried one, but only while it is still valid (an expired licence is never offered again, so it cannot be re-submitted by habit).
// Nothing new is stored: the licence already lives on each order (reference, issuer, expiry).
export interface RememberedLicence { ref: string; issuer: string; expiry: string }

/** Pure: picks what to offer from a stored licence, or null when there is nothing usable. */
export function usableLicence(row: { applicatorCredentialRef: string | null; applicatorLicenceIssuer: string | null; applicatorLicenceExpiry: Date | string | null } | null | undefined, now: Date = new Date()): RememberedLicence | null {
  if (!row?.applicatorCredentialRef) return null;
  const expiry = row.applicatorLicenceExpiry ? (typeof row.applicatorLicenceExpiry === "string" ? row.applicatorLicenceExpiry.slice(0, 10) : row.applicatorLicenceExpiry.toISOString().slice(0, 10)) : "";
  if (expiry && dealerLicenceExpired(expiry, now)) return null;
  return { ref: row.applicatorCredentialRef, issuer: row.applicatorLicenceIssuer ?? "", expiry };
}

export async function readRememberedLicence(tenantId: string, customerId: string): Promise<RememberedLicence | null> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({
      where: { tenantId, customerId, applicatorCredentialRef: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { applicatorCredentialRef: true, applicatorLicenceIssuer: true, applicatorLicenceExpiry: true },
    })
  );
  return usableLicence(row);
}
