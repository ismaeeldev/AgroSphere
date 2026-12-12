import type Stripe from "stripe";
import { withPlatformContext } from "@/lib/auth-db";
import { recordWebhookAlert, WEBHOOK_ALERT_ACTIONS } from "../webhook-guards";
import { payLog } from "@/lib/payments/log-err";
import { accountIdWhere } from "@/lib/stripe/connect-account-crypto";

// F-3914: `payout.failed` on a store's Connect account (wrong bank details, a closed account). Before this the receiver acked it "ignored" and
// nobody knew the store's money was not arriving. Recorded as a staff-visible alert on the store (the audit trail the dashboard reads).
export async function handlePayoutFailed(event: Stripe.Event): Promise<void> {
  const account = event.account;
  if (!account) return; // a platform payout is not a store's payout
  const payout = event.data.object as { id?: string; amount?: number; currency?: string; failure_code?: string | null; failure_message?: string | null };
  const tenant = await withPlatformContext((tx) => tx.tenant.findFirst({ where: accountIdWhere(account) /* PAY-3: the column is encrypted (SD-417); match the blind index */, select: { id: true } }));
  payLog.error(`[payout-failed] ${event.id}: payout ${payout.id ?? "?"} failed (${payout.failure_code ?? "no code"}) on ${tenant ? "a store" : "an unknown account"}.`);
  await recordWebhookAlert({
    tenantId: tenant?.id ?? null,
    action: WEBHOOK_ALERT_ACTIONS.PAYOUT_FAILED,
    targetType: tenant ? "Tenant" : "StripeEvent",
    targetId: tenant?.id ?? event.id,
    metadata: { stripeEventId: event.id, payoutId: payout.id ?? null, failureCode: payout.failure_code ?? null, amountMinor: payout.amount ?? null, currency: payout.currency ?? null },
  });
}
