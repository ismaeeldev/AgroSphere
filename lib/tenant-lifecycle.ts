import { withPlatformContext } from "./auth-db";
import { AUDIT_ACTIONS } from "./audit-actions";

export type ReactivationTrigger = "payment_recovery" | "manual";

// Module 5.5 (SRS 2.2.3). Two distinct triggers call this SAME function:
//   1. "payment_recovery" — fully automatic, called by a later Stripe-webhook module on a
//      successful billing-recovery payment (RESOLVED by Module 13.1, see
//      docs/master-guide/13-super-admin-remaining/13.1-billing-subscriptions.md's Master Prompt
//      step 3 — the webhook call site, not this function, was the only deferred piece).
//   2. "manual" — the platform_owner-gated API route in this same sub-module
//      (app/api/super-admin/tenants/[id]/reactivate/route.ts), which itself separately REJECTS
//      calling this with trigger:"manual" against a billing-suspended tenant before ever reaching
//      here — that rejection is the route's own responsibility, not this function's, since the
//      automatic webhook caller must remain free to call this unconditionally on its own trigger.
export async function reactivateTenant(
  tenantId: string,
  trigger: ReactivationTrigger,
  actor?: { id: string | null; name: string | null }
): Promise<boolean> {
  return withPlatformContext(async (tx) => {
    // Same atomic race-closing pattern as suspend/approve/reject — reactivating a tenant that
    // isn't currently suspended is a 409-class no-op, never a silent double-reactivate.
    const updated = await tx.tenant.updateMany({
      where: { id: tenantId, status: "suspended" },
      data: { status: "active", suspensionReason: null, suspensionReasonDetail: null, suspendedAt: null },
    });
    if (updated.count !== 1) return false;

    await tx.auditLog.create({
      data: {
        actorUserId: actor?.id ?? null,
        actorNameSnapshot: actor?.name ?? (trigger === "payment_recovery" ? "system:payment-recovery" : "platform-admin"),
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_REACTIVATED,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { trigger },
      },
    });
    return true;
  });
}

// Module 5.5 — platform_owner-only, within the 30-day recovery window (the route calling this
// already confirms hardDeletedAt IS NULL before offering the Restore action at all). Per the
// "Deliberate design choice" in 5.5's spec: status was NEVER touched by delete, so there is
// nothing to restore it to — this function only ever clears the 3 delete-marker fields.
export async function restoreTenant(
  tenantId: string,
  actor?: { id: string | null; name: string | null }
): Promise<boolean> {
  return withPlatformContext(async (tx) => {
    const updated = await tx.tenant.updateMany({
      where: { id: tenantId, deletedAt: { not: null }, hardDeletedAt: null },
      data: { deletedAt: null, deletionRecoveryExpiresAt: null, subdomainRetired: false },
    });
    if (updated.count !== 1) return false;

    await tx.auditLog.create({
      data: {
        actorUserId: actor?.id ?? null,
        actorNameSnapshot: actor?.name ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_RESTORED,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: {},
      },
    });
    return true;
  });
}
