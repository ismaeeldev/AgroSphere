import type Stripe from "stripe";

// Module 8.1 (SRS 5.2.3) — ONE definition of "this Express account can take payments", shared by
// the return page (live re-check) and the account.updated webhook handler, so the two can never
// disagree about what "complete" means.
export type AccountHealth = {
  /** details_submitted AND transfers + card_payments both active AND no disabled_reason. */
  complete: boolean;
  /** a capability is not active, or Stripe has set a disabled_reason. */
  restricted: boolean;
  disabledReason: string | null;
};

export function evaluateAccount(
  account: Pick<Stripe.Account, "capabilities" | "requirements" | "details_submitted">
): AccountHealth {
  const transfers = account.capabilities?.transfers === "active";
  const charges = account.capabilities?.card_payments === "active";
  const disabledReason = account.requirements?.disabled_reason ?? null;
  const restricted = !transfers || !charges || disabledReason !== null;
  return {
    complete: Boolean(account.details_submitted) && !restricted,
    restricted,
    disabledReason,
  };
}
