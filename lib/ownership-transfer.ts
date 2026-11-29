import type { Prisma } from "@prisma/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Ownership transfer core (SRS 3.1.5), extracted from app/api/dashboard/staff/transfer-ownership/route.ts so it can be tested against
// the real database. Runs inside the caller's withTenantContext transaction.
//
// Audit B-004: the transfer previously left Tenant.ownerEmail / Tenant.ownerName on the OUTGOING owner. Billing grace notices, price-change
// notices, incident notices and the Stripe customer email all read Tenant.ownerEmail, so after a transfer (or the old owner's later removal)
// they kept going to a person who no longer controls the store. The new owner's identity is now written in the same transaction.
export type OwnershipTransferResult = "ok" | "not_owner";
/** Thrown INSIDE the transaction so the already-applied demotion rolls back (the caller maps it to a 400). */
export class InvalidTransferTargetError extends Error {}

export async function applyOwnershipTransfer(
  tx: Prisma.TransactionClient,
  p: { tenantId: string; actor: { id: string; name?: string | null; email?: string | null }; targetUserId: string }
): Promise<OwnershipTransferResult> {
  const { tenantId, actor, targetUserId } = p;
  // Atomically demote the actor FIRST, only if they are still the owner; a concurrent transfer that already demoted them makes count 0.
  const demoted = await tx.user.updateMany({
    where: { id: actor.id, tenantId, roles: { has: "tenant_owner" } },
    data: { roles: ["tenant_admin"], sessionVersion: { increment: 1 } },
  });
  if (demoted.count !== 1) return "not_owner";
  const target = await tx.user.findFirst({ where: { id: targetUserId, tenantId } });
  if (!target || !target.roles.includes("tenant_admin")) throw new InvalidTransferTargetError();

  // Full REPLACEMENT of both users' roles arrays, never additive. Conditional on the target still being an admin (a concurrent role change aborts).
  const promoted = await tx.user.updateMany({ where: { id: targetUserId, tenantId, roles: { has: "tenant_admin" } }, data: { roles: ["tenant_owner"], sessionVersion: { increment: 1 } } });
  if (promoted.count !== 1) throw new InvalidTransferTargetError();
  await tx.tenant.update({ where: { id: tenantId }, data: { ownerEmail: target.email, ownerName: target.name ?? target.email } });
  await tx.auditLog.create({
    data: {
      actorUserId: actor.id,
      actorNameSnapshot: actor.name ?? actor.email ?? "staff",
      tenantId,
      action: AUDIT_ACTIONS.OWNERSHIP_TRANSFERRED,
      targetType: "User",
      targetId: targetUserId,
      metadata: { outgoingOwnerId: actor.id, newOwnerId: targetUserId },
    },
  });
  return "ok";
}
