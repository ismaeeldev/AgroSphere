import type { Session } from "next-auth";
import { GuardError } from "./types";

// Sixth dimension of SRS 5.1.2's pipeline. Per the guard table, email verification is NEVER a
// hard gate anywhere in Module 3's scope — /checkout and /profile show a persistent dismissible
// banner only (a UI-layer concern for a later module, not a route-blocking guard). Every current
// call site passes hard: false.
//
// Built now, with a real hard: true branch, specifically so Module 6's /dashboard/account
// MFA-enrollment route (SRS 5.1.6a's one named exception — tenant_owner must have a verified
// email before enrolling in MFA) has a function ready to call with hard: true once that route is
// built. Do not remove the hard: true branch as "dead code" — it is a deliberate forward
// reference, not unused.
export async function requireEmailVerified(session: Session, hard: boolean): Promise<void> {
  if (!hard) return;

  const verified = session.user.emailVerified !== null && session.user.emailVerified !== undefined;
  if (!verified) {
    throw new GuardError("forbidden", "Email verification required before this action");
  }
}
