import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "./client";

// Module 8.1 — Express connected-account creation + Account Link generation.

/**
 * Returns the tenant's Connect account id, creating the Express account if there is none yet.
 * Race-safe against a double-click / two tabs: the Stripe create call carries a deterministic
 * idempotency key (so concurrent calls get the SAME account back from Stripe), and the DB write
 * is a conditional `updateMany ... WHERE stripeConnectAccountId IS NULL` — whichever write loses
 * re-reads the winner's id instead of overwriting it.
 */
export async function ensureConnectAccount(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, ownerEmail: true, name: true, isDemo: true },
  });
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.stripeConnectAccountId) return tenant.stripeConnectAccountId;
  // Module 15.4 demo-tenant lock (defence in depth, same rule as assessCheckoutGate): the demo
  // tenant may only ever create TEST-mode Stripe resources.
  if (tenant.isDemo && !(process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_")) {
    throw new Error("The demo tenant can only use Stripe test mode.");
  }

  const stripe = getStripe();
  const account = await stripe.accounts.create(
    {
      type: "express",
      email: tenant.ownerEmail ?? undefined,
      business_profile: { name: tenant.name },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      metadata: { tenantId },
    },
    { idempotencyKey: `agrosphere-connect-account-${tenantId}` }
  );

  await prisma.tenant.updateMany({
    where: { id: tenantId, stripeConnectAccountId: null },
    data: { stripeConnectAccountId: account.id },
  });
  const after = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeConnectAccountId: true } });
  return after?.stripeConnectAccountId ?? account.id;
}

/** A fresh, single-use onboarding link. `refresh_url` re-enters the connect route (expired link). */
export async function createOnboardingLink(accountId: string, origin: string): Promise<Stripe.AccountLink> {
  return getStripe().accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${origin}/api/dashboard/billing/stripe/connect`,
    return_url: `${origin}/dashboard/billing/stripe/return`,
  });
}
