import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { STAFF_ROLES } from "@/lib/staff-roles";

// Closing pass F (item 5): lost-authenticator recovery when the account has neither its authenticator NOR a recovery code.
// Authority ladder (docs/MFA-RECOVERY-RUNBOOK.md):
//   staff member   -> tenant owner (any staff) or tenant admin (non-admin staff) resets their MFA   (resetStaffMfa)
//   tenant owner   -> platform_owner with a fresh MFA step-up, from Super Admin                     (resetTenantOwnerMfa)
//   platform owner -> someone with DATABASE access runs scripts/db/reset-platform-owner-mfa.mts        (resetPlatformOwnerMfa)
// All paths: clear the secret + recovery codes, bump sessionVersion (every session dies), write an AuditLog row, never touch the password.
// The target must re-enrol (forced at next sign-in by the MFA gates) and is shown a NEW set of recovery codes.

type Tx = Parameters<Parameters<typeof withTenantContext>[1]>[0];

async function wipe(tx: Tx, userId: string) {
  await tx.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecret: null, sessionVersion: { increment: 1 } } });
  await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
}

export type ResetResult = { ok: true; targetEmail: string | null } | { ok: false; reason: "not_found" | "forbidden" | "self" | "not_enrolled" };

export async function resetStaffMfa(p: {
  tenantId: string;
  actor: { id: string; name?: string | null; email?: string | null; roles: string[] };
  targetUserId: string;
}): Promise<ResetResult> {
  const { tenantId, actor, targetUserId } = p;
  if (targetUserId === actor.id) return { ok: false, reason: "self" }; // own MFA goes through /dashboard/mfa/reset (password + code)
  return withTenantContext(tenantId, async (tx): Promise<ResetResult> => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${targetUserId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const target = await tx.user.findFirst({
      where: { id: targetUserId, tenantId, roles: { hasSome: [...STAFF_ROLES] } },
      select: { id: true, email: true, roles: true, mfaEnabled: true },
    });
    if (!target) return { ok: false, reason: "not_found" };
    const actorIsOwner = actor.roles.includes("tenant_owner");
    // The owner's own MFA is recovered by the platform (resetTenantOwnerMfa); an admin may not touch another admin.
    if (target.roles.includes("tenant_owner")) return { ok: false, reason: "forbidden" };
    if (!actorIsOwner && target.roles.includes("tenant_admin")) return { ok: false, reason: "forbidden" };
    if (!target.mfaEnabled) return { ok: false, reason: "not_enrolled" };
    await wipe(tx, targetUserId);
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.ACCOUNT_MFA_RESET_BY_ADMIN,
        targetType: "User",
        targetId: targetUserId,
        metadata: { scope: "tenant_staff", targetRoles: target.roles },
      },
    });
    return { ok: true, targetEmail: target.email };
  });
}

export async function resetTenantOwnerMfa(p: { tenantId: string; actor: { id: string; name?: string | null; email?: string | null } }): Promise<ResetResult> {
  const { tenantId, actor } = p;
  // The owner row lives under the tenant (RLS): find and wipe in the tenant context, then write the platform-level audit row.
  const r = await withTenantContext(tenantId, async (tx): Promise<ResetResult & { ownerId?: string }> => {
    const owner = await tx.user.findFirst({ where: { tenantId, roles: { has: "tenant_owner" } }, select: { id: true, email: true } });
    if (!owner) return { ok: false, reason: "not_found" };
    await wipe(tx, owner.id);
    return { ok: true, targetEmail: owner.email, ownerId: owner.id };
  });
  if (!r.ok) return r;
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.ACCOUNT_MFA_RESET_BY_ADMIN,
        targetType: "User",
        targetId: r.ownerId ?? null,
        metadata: { scope: "tenant_owner", tenantId },
      },
    })
  );
  return { ok: true, targetEmail: r.targetEmail };
}

/** CLI path (scripts/db/reset-platform-owner-mfa.mts): requires DATABASE access, which is the trust anchor. */
export async function resetPlatformOwnerMfa(p: { email: string; operator: string }): Promise<ResetResult> {
  return withPlatformContext(async (tx): Promise<ResetResult> => {
    const u = await tx.user.findFirst({ where: { tenantId: null, email: p.email.trim().toLowerCase(), roles: { has: "platform_owner" } }, select: { id: true, email: true } });
    if (!u) return { ok: false, reason: "not_found" };
    await wipe(tx as unknown as Tx, u.id);
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: `CLI break-glass (${p.operator.slice(0, 80)})`,
        tenantId: null,
        action: AUDIT_ACTIONS.ACCOUNT_MFA_RESET_BY_ADMIN,
        targetType: "User",
        targetId: u.id,
        metadata: { scope: "platform_owner", via: "scripts/reset-platform-owner-mfa.mts" },
      },
    });
    return { ok: true, targetEmail: u.email };
  });
}
