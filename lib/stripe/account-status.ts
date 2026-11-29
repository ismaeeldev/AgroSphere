import type Stripe from "stripe";

// Module 8.1 (SRS 5.2.3) — ONE definition of "this Express account can take payments", shared by
// the return page (live re-check) and the account.updated webhook handler, so the two can never
// disagree about what "complete" means.
//
// Module 8 audit B5: a capability that is merely `pending` (Stripe is still verifying the data the
// owner submitted, seconds to days) is NOT a restriction. It is its own state, `verifying`, so the
// UI says "submitted, verifying" instead of "more steps needed", and a previously complete tenant
// whose capability briefly goes pending during re-verification is not switched off or e-mailed.
export type AccountHealth = {
  /** details_submitted AND transfers + card_payments both active AND no disabled_reason. */
  complete: boolean;
  /** a capability is inactive, a requirement is past due, or Stripe set a (non-verification) disabled_reason. */
  restricted: boolean;
  /** details submitted, nothing left for the owner to do, Stripe is still verifying. */
  verifying: boolean;
  disabledReason: string | null;
  /** Number of requirements the owner still has to supply. */
  currentlyDue: number;
};

const PENDING_VERIFICATION_REASON = "requirements.pending_verification";

export function evaluateAccount(
  account: Pick<Stripe.Account, "capabilities" | "requirements" | "details_submitted">
): AccountHealth {
  const transfers = account.capabilities?.transfers;
  const charges = account.capabilities?.card_payments;
  const disabledReason = account.requirements?.disabled_reason ?? null;
  const currentlyDue = account.requirements?.currently_due?.length ?? 0;
  const pastDue = account.requirements?.past_due?.length ?? 0;

  const bothActive = transfers === "active" && charges === "active";
  const notUsable = (s: string | undefined) => s !== "active" && s !== "pending";
  const anyInactive = notUsable(transfers) || notUsable(charges);
  const hardDisabled = disabledReason !== null && disabledReason !== PENDING_VERIFICATION_REASON;

  const restricted = anyInactive || hardDisabled || pastDue > 0;
  const complete = Boolean(account.details_submitted) && bothActive && disabledReason === null;
  const verifying =
    !complete && !restricted && Boolean(account.details_submitted) && currentlyDue === 0;
  return { complete, restricted, verifying, disabledReason, currentlyDue };
}

/** Plain-language text for Stripe's `disabled_reason` (null when there is nothing useful to say). */
export function describeDisabledReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  if (reason.startsWith("rejected.")) return "Stripe could not approve this account.";
  switch (reason) {
    case "requirements.past_due":
      return "Stripe needs information from you that is overdue.";
    case "requirements.pending_verification":
      return "Stripe is verifying the information you submitted.";
    case "under_review":
    case "listed":
      return "Stripe is reviewing your account.";
    default:
      return "Stripe has paused payments on this account until it is reviewed.";
  }
}
