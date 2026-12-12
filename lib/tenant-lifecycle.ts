import type { Prisma } from "@prisma/client";
import { withPlatformContext } from "./auth-db";
import { AUDIT_ACTIONS } from "./audit-actions";
import { prisma } from "./prisma";
import { invalidateTenantCache } from "./tenant-cache";

// Post-commit cache eviction so a suspend/reactivate is visible on the storefront immediately
// rather than after the cached-tenant TTL. Failures are logged, never thrown.
async function invalidateBySubdomainOf(tenantId: string, label: string): Promise<void> {
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
    if (t) await invalidateTenantCache(t.subdomain);
  } catch (err) {
    console.error(`Tenant cache invalidation failed after ${label} for ${tenantId}:`, err);
  }
}

// "billing_override": owner-only manual override of a billing suspension (payment arrived off-platform or the
// webhook is delayed). The route requires step-up MFA and a written reason, stored in the audit metadata.
export type ReactivationTrigger = "payment_recovery" | "manual" | "billing_override";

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
  actor?: { id: string | null; name: string | null },
  overrideReason?: string
): Promise<boolean> {
  const ok = await withPlatformContext(async (tx) => {
    // Same atomic race-closing pattern as suspend/approve/reject — reactivating a tenant that
    // isn't currently suspended is a 409-class no-op, never a silent double-reactivate.
    const updated = await tx.tenant.updateMany({
      // Module 13.1 hardening: the two triggers are mutually exclusive by suspension reason. A payment-recovery
      // trigger may ONLY lift a billing suspension; a manual one may NEVER lift a billing suspension.
      where: {
        id: tenantId,
        status: "suspended",
        // PAY-7: an automatic payment-recovery must never revive a soft-deleted store (void invoices from the deletion pause also reach here).
        ...(trigger === "payment_recovery" ? { deletedAt: null } : {}),
        ...(trigger === "payment_recovery"
          ? { suspensionReason: "billing" as const }
          : trigger === "billing_override"
            ? { suspensionReason: "billing" as const }
            : { OR: [{ suspensionReason: null }, { suspensionReason: { not: "billing" as const } }] }),
      },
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
        metadata: overrideReason ? { trigger, reason: overrideReason } : { trigger },
      },
    });
    return true;
  });
  if (ok) await invalidateBySubdomainOf(tenantId, "reactivate");
  return ok;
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
      // An already-elapsed recovery window is not restorable (the purge job may be mid-flight).
      // Returning false makes the route answer 409 not_restorable.
      where: {
        id: tenantId,
        deletedAt: { not: null },
        hardDeletedAt: null,
        deletionRecoveryExpiresAt: { gt: new Date() },
      },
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

// Module 13.1: the single suspend implementation for AUTOMATED callers (the grace-period job). Same atomic conditional update and
// audit shape as the Super Admin suspend route; returns false when the tenant is already suspended or missing. The Tx variant lets the
// caller hold a row lock (e.g. on the unpaid invoice) in the same transaction.
export async function suspendTenantInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  reason: "billing" | "policy_violation" | "other",
  detail: string | null,
  actor: { id: string | null; name: string },
  auditAction: string = AUDIT_ACTIONS.TENANT_SUSPENDED
): Promise<boolean> {
  const updated = await tx.tenant.updateMany({
    where: { id: tenantId, status: "active", deletedAt: null }, // F-608: only an active store can be suspended (never a pending, rejected or already-suspended one)
    data: { status: "suspended", suspensionReason: reason, suspensionReasonDetail: detail, suspendedAt: new Date() },
  });
  if (updated.count !== 1) return false;
  await tx.auditLog.create({
    data: {
      actorUserId: actor.id,
      actorNameSnapshot: actor.name,
      tenantId: null,
      action: auditAction,
      targetType: "Tenant",
      targetId: tenantId,
      metadata: { reason, detail },
    },
  });
  return true;
}

export async function suspendTenant(
  tenantId: string,
  reason: "billing" | "policy_violation" | "other",
  detail: string | null,
  actor: { id: string | null; name: string },
  auditAction: string = AUDIT_ACTIONS.TENANT_SUSPENDED
): Promise<boolean> {
  const ok = await withPlatformContext((tx) => suspendTenantInTx(tx, tenantId, reason, detail, actor, auditAction));
  if (ok) await invalidateBySubdomainOf(tenantId, "suspend");
  return ok;
}
