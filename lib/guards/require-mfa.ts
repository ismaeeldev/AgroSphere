import type { Session } from "next-auth";
import { withTenantContext, withPlatformContext } from "../auth-db";
import { GuardError, type MfaContext } from "./types";

// Fifth dimension of SRS 5.1.2's pipeline.
//
// - context "super-admin": hard block for ANY platform role (platform_owner/platform_staff)
//   without mfaEnabled, on EVERY request to the entire /super-admin/* tree. Redirects to
//   /super-admin/mfa-setup — NOT built until Module 5; a 404 there is an expected, temporary gap
//   during this guide's own build-out, not a defect in this guard's logic.
// - context "dashboard-billing" / "dashboard-staff-removal": hard block specifically for
//   tenant_owner without mfaEnabled. Redirects to /dashboard/account — NOT built until Module 9,
//   same expected-gap reasoning.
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
  freshMfaEnabled?: boolean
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
    return;
  }

  // "dashboard-billing" / "dashboard-staff-removal"
  const isTenantOwner = session.user.roles.includes("tenant_owner");
  if (isTenantOwner && !mfaEnabled) {
    throw new GuardError("mfa_required", "tenant_owner requires MFA enrollment for this action", {
      redirectTo: "/dashboard/account",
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
