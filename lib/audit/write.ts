import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import type { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Module 12.7 (qa12b) - one best-effort writer for tenant-visible staff audit rows from route handlers whose
// mutation lives in a lib function (bundles, volume pricing, invoices, order export). The row is written AFTER
// the mutation succeeded and never fails the caller: the user's action already happened, so an audit hiccup is
// logged (error NAME only - no PII, no metadata) instead of turning a success into a 500.
// Metadata must stay small and PII-free (ids, names of catalog things, counts); the tenant audit view also
// redacts by key, but nothing secret should be put here in the first place.

export type TenantAuditActor = { id: string; name: string };
type AuditActionValue = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export async function writeTenantAudit(
  tenantId: string,
  actor: TenantAuditActor,
  action: AuditActionValue,
  target: { type: string; id: string | null },
  metadata: Prisma.InputJsonObject = {},
): Promise<boolean> {
  try {
    await withTenantContext(tenantId, (tx) =>
      tx.auditLog.create({
        data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId, action, targetType: target.type, targetId: target.id, metadata },
      }),
    );
    return true;
  } catch (err) {
    console.warn("[audit] write failed:", action, err instanceof Error ? err.name : "error");
    return false;
  }
}

// Round 5: image uploads only know the actor id (guards differ per area), so resolve the display name here. Best effort.
export async function auditImageUpload(tenantId: string, actorId: string, area: string, bytes: number): Promise<void> {
  try {
    const { AUDIT_ACTIONS: A } = await import("@/lib/audit-actions");
    const u = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { id: actorId, tenantId }, select: { name: true, email: true } }));
    await writeTenantAudit(tenantId, { id: actorId, name: u?.name ?? u?.email ?? "staff" }, A.IMAGE_UPLOADED, { type: "Tenant", id: tenantId }, { area, bytes });
  } catch {
    /* never fail the upload */
  }
}
