import { prisma } from "@/lib/prisma";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";

// Module 8.5 defence-in-depth: a Stripe event applied to an order must come from the platform
// account itself (event.account empty - our destination charges and refunds live there) or from
// THAT tenant's own connected account. An event signed for a different connected account that
// merely carries another tenant's orderId in metadata must never touch that tenant's order.

export type TenantConnectLookup = (tenantId: string) => Promise<string | null>;

const defaultLookup: TenantConnectLookup = async (tenantId) => {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeConnectAccountId: true } });
  return decryptAccountId(t?.stripeConnectAccountId);
};

export async function eventAccountMatchesTenant(
  tenantId: string,
  eventAccount: string | null | undefined,
  lookup: TenantConnectLookup = defaultLookup
): Promise<boolean> {
  if (!eventAccount) return true;
  const own = await lookup(tenantId);
  return own !== null && own === eventAccount;
}
