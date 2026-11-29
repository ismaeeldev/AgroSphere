import type { Session } from "next-auth";
import { withTenantContext, withPlatformContext } from "../auth-db";
import { GuardError, PLATFORM_MFA_SESSION_TTL_SECONDS, type MfaContext } from "./types";
import { guardTenantFor } from "./session-guard-data";

/** True when a platform session proved TOTP (Session.mfaVerifiedAt) within PLATFORM_MFA_SESSION_TTL_SECONDS. */
export function isPlatformMfaFresh(mfaVerifiedAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!mfaVerifiedAt) return false;
  const age = now.getTime() - mfaVerifiedAt.getTime();
  return age >= -5000 && age <= PLATFORM_MFA_SESSION_TTL_SECONDS * 1000;
}

/**
 * F-430: refunds and refund-and-cancel move money, so on a REAL production deployment the owner, admins and finance managers must have two-step verification
 * enrolled to run them. Off outside production (local, staging, CI and the test suites keep working unchanged); REQUIRE_MFA_FOR_REFUNDS=1 forces it on,
 * =0 forces it off. The demo tenant is exempt (its staff accounts are public).
 */
export function refundMfaRequired(env: Record<string, string | undefined> = process.env): boolean {
  if (env.REQUIRE_MFA_FOR_REFUNDS === "0") return false;
  if (env.REQUIRE_MFA_FOR_REFUNDS === "1") return true;
  return env.NODE_ENV === "production" && env.VERCEL_ENV === "production" && env.NEXT_PUBLIC_IS_STAGING !== "true";
}
const REFUND_MFA_ROLES = ["tenant_owner", "tenant_admin", "finance_manager"];

// Fifth dimension of SRS 5.1.2's pipeline.
//
// - context "super-admin": hard block for ANY platform role (platform_owner/platform_staff)
//   without mfaEnabled, on EVERY request to the entire /super-admin/* tree. Redirects to
//   /super-admin/mfa-setup — NOT built until Module 5; a 404 there is an expected, temporary gap
//   during this guide's own build-out, not a defect in this guard's logic.
// - context "dashboard-billing" / "dashboard-staff-removal": hard block specifically for
//   tenant_owner without mfaEnabled. Redirects to /dashboard/mfa-required (an explained enrolment
//   prompt; the page-level redirect adds ?returnTo= so the owner comes back to the gated page).
// - context undefined (the default for every generic /dashboard/* route reached only through the
//   shell-level guard call): no-op. Per SRS 5.1.2, "every other /dashboard/* route stays
//   reachable, soft nudge only" — this guard enforces nothing in that case; a UI-level nudge is a
//   later module's concern, not this guard's.
// - /checkout, /profile: not a gate at MVP — never called with any context from those pipelines.
//
// freshMfaEnabled, when provided, MUST have come from the SAME query/transaction as the caller's
// sessionVersion read (requireSession's single SELECT) — reusing it here avoids a second
// database round-trip and avoids a window where sessionVersion and mfaEnabled could reflect
// different transaction snapshots from two separate "fresh" reads. If this guard is ever invoked
// independently of requireSession, it does its own fresh read below, matching whichever context
// (tenant vs. platform) the session actually belongs to.
export async function requireMfa(
  session: Session,
  context?: MfaContext,
  freshMfaEnabled?: boolean,
  mfaVerified?: boolean
): Promise<void> {
  if (!context) return;

  const mfaEnabled =
    freshMfaEnabled !== undefined
      ? freshMfaEnabled
      : await fetchFreshMfaEnabled(session);

  if (context === "super-admin") {
    const isPlatformRole = session.user.roles.some((r) => r === "platform_owner" || r === "platform_staff");
    if (isPlatformRole && !mfaEnabled) {
      throw new GuardError("mfa_required", "Platform account requires MFA enrollment", {
        redirectTo: "/super-admin/mfa-setup",
      });
    }
    // Enrolled platform account: THIS session must have completed TOTP (login-time code, or enrolment on this session).
    // A password-only session (created before enrolment, or before this check existed) is treated as unauthenticated and
    // sent back to /super-admin/login to sign in with a code. Not-yet-enrolled accounts are handled by the branch above.
    if (isPlatformRole && mfaEnabled && mfaVerified !== true) {
      throw new GuardError("unauthenticated", "Platform session has not completed MFA", { redirectTo: "/super-admin/login" });
    }
    return;
  }

  if (context === "dashboard-refund") {
    const isDemo = guardTenantFor(session, session.user.tenantId)?.isDemo === true;
    if (!isDemo && refundMfaRequired() && !mfaEnabled && session.user.roles.some((r) => REFUND_MFA_ROLES.includes(r))) {
      throw new GuardError("mfa_required", "Refunds require two-step verification", { redirectTo: "/dashboard/mfa-required" });
    }
    return;
  }

  // "dashboard-billing" / "dashboard-staff-removal"
  // SD-223: staff removal / role change also hard-require MFA for tenant_admin (who can run them); billing stays owner-only.
  const isTenantOwner = session.user.roles.includes("tenant_owner");
  const isGatedAdmin = context === "dashboard-staff-removal" && session.user.roles.includes("tenant_admin");
  if ((isTenantOwner || isGatedAdmin) && !mfaEnabled) {
    throw new GuardError("mfa_required", "tenant_owner requires MFA enrollment for this action", {
      redirectTo: "/dashboard/mfa-required",
    });
  }
}

async function fetchFreshMfaEnabled(session: Session): Promise<boolean> {
  const userId = session.user.id;
  const fresh = session.user.tenantId
    ? await withTenantContext(session.user.tenantId, (tx) =>
        tx.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } })
      )
    : await withPlatformContext((tx) => tx.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } }));
  return fresh?.mfaEnabled ?? false;
}
