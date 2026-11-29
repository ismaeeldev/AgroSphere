import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";

// F-426: Stripe Customer Portal for the platform subscription: the owner downloads invoices, updates the card and (as configured in the Stripe
// dashboard) cancels, without a support ticket. Returns null when the tenant has no Stripe customer yet (nothing to manage).
export async function createBillingPortalUrl(tenantId: string, returnUrl: string, stripe: Pick<Stripe, "billingPortal"> = getStripe()): Promise<string | null> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeCustomerId: true, isDemo: true } });
  if (!t?.stripeCustomerId || t.isDemo) return null;
  const session = await stripe.billingPortal.sessions.create({ customer: t.stripeCustomerId, return_url: returnUrl });
  return session.url;
}
