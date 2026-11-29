import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// F-102: the applicant withdraws a PENDING application. Same terminal state as a review rejection (status rejected, subdomain renamed so the name is free
// for a corrected application, audit row with the original subdomain), but with the reason "Withdrawn by the applicant" and no rejection email.
export const WITHDRAWN_REASON = "Withdrawn by the applicant";

export const EXPIRED_REASON = "Application expired after 60 days without a decision";
export const APPLICATION_EXPIRY_DAYS = 60;

export async function withdrawApplication(tenantId: string, reason: string = WITHDRAWN_REASON, actorName = "applicant"): Promise<{ withdrawn: boolean }> {
  return withPlatformContext(async (tx) => {
    const updated = await tx.tenant.updateMany({ where: { id: tenantId, status: "pending", deletedAt: null }, data: { status: "rejected", rejectionReason: reason } });
    if (updated.count !== 1) return { withdrawn: false };
    const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { subdomain: true } });
    await tx.tenant.update({ where: { id: tenantId }, data: { subdomain: `rejected-${tenantId.toLowerCase()}`.slice(0, 63) } });
    await tx.auditLog.create({
      data: { actorUserId: null, actorNameSnapshot: actorName, tenantId: null, action: AUDIT_ACTIONS.TENANT_REJECTED, targetType: "Tenant", targetId: tenantId, metadata: { reason, originalSubdomain: t.subdomain, withdrawn: reason === WITHDRAWN_REASON, expired: reason === EXPIRED_REASON } },
    });
    return { withdrawn: true };
  });
}
