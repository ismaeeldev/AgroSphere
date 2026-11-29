import { cache } from "react";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { unstable_cache, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assessCheckoutGate, type CheckoutGateReason } from "@/lib/checkout/take-rate";

// SF2: the SAME pre-Stripe gate that create-session enforces (assessCheckoutGate), evaluated up front so /cart and
// /checkout can show a friendly "this store is not accepting online payments yet" state instead of letting the
// farmer fill a form and hit an error. create-session still enforces the gate server-side (this is UX, not security).

export type SupportContact = { email: string | null; phone: string | null; hours: string | null };

export type PaymentReadiness = { ready: true } | { ready: false; reason: CheckoutGateReason; support: SupportContact; /** The public demo store: payments are off by design, not "still being set up". */ isDemo?: boolean };

async function readReadiness(tenantId: string): Promise<PaymentReadiness> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, stripeOnboardingComplete: true, isDemo: true, supportEmail: true, supportPhone: true, supportHours: true, storeClosedMessage: true },
  });
  if (!t) return { ready: false, reason: "stripe_not_ready", support: { email: null, phone: null, hours: null } };
  const gate = assessCheckoutGate({
    stripeConnectAccountId: t.stripeConnectAccountId,
    stripeOnboardingComplete: t.stripeOnboardingComplete,
    isDemo: t.isDemo,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    storeClosedMessage: t.storeClosedMessage,
  });
  if (gate.ok) return { ready: true };
  return { ready: false, reason: gate.reason, support: { email: t.supportEmail, phone: t.supportPhone, hours: t.supportHours }, isDemo: t.isDemo };
}

/**
 * Cached 10 s (tag-invalidated) (+ per-render dedupe): this only drives the friendly UI state. create-session re-runs the real gate on every payment
 * attempt, so a stale value can never let a payment through or block one.
 */
/** B-002: short TTL plus explicit invalidation when Connect readiness changes (webhook, return page, reset). */
export const READINESS_TTL_S = 10;
export const readinessTag = (tenantId: string) => `payment-readiness:${tenantId}`;

/** Drops the cached readiness for a tenant. Safe outside a Next request context (scripts, tests, Inngest): never throws. */
export function invalidatePaymentReadiness(tenantId: string): void {
  try {
    revalidateTag(readinessTag(tenantId), { expire: 0 });
  } catch {
    /* no Next cache context: the short TTL still bounds staleness */
  }
}

export async function invalidatePaymentReadinessByAccount(accountId: string): Promise<void> {
  try {
    const t = await prisma.tenant.findFirst({ where: accountIdWhere(accountId), select: { id: true } });
    if (t) invalidatePaymentReadiness(t.id);
  } catch {
    /* best effort */
  }
}

export const getPaymentReadiness = cache(async (tenantId: string): Promise<PaymentReadiness> => {
  try {
    return await unstable_cache(() => readReadiness(tenantId), ["payment-readiness", tenantId], { revalidate: READINESS_TTL_S, tags: [readinessTag(tenantId)] })();
  } catch {
    return readReadiness(tenantId); // no Next cache context (scripts, tests): read directly
  }
});
