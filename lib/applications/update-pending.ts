import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// F-102: the applicant corrects the owner email and/or plan of an application that is still PENDING (before review). A conditional update (status = pending,
// not deleted) makes a late call harmless; the audit row keeps the before/after so staff can see what changed.
export const APPLICATION_PLANS = ["startup", "standard", "business"] as const;
export type ApplicationPlan = (typeof APPLICATION_PLANS)[number];

export type UpdatePendingResult =
  | { updated: false }
  | { updated: true; tenantName: string; ownerEmail: string; previousEmail: string | null; emailChanged: boolean; planChanged: boolean };

export async function updatePendingApplication(tenantId: string, changes: { ownerEmail?: string; plan?: ApplicationPlan }): Promise<UpdatePendingResult> {
  const nextEmail = changes.ownerEmail?.trim().toLowerCase();
  return withPlatformContext(async (tx) => {
    const cur = await tx.tenant.findFirst({ where: { id: tenantId, status: "pending", deletedAt: null }, select: { name: true, ownerEmail: true, plan: true } });
    if (!cur) return { updated: false } as const;
    const emailChanged = !!nextEmail && nextEmail !== (cur.ownerEmail ?? "").toLowerCase();
    const planChanged = !!changes.plan && changes.plan !== cur.plan;
    if (!emailChanged && !planChanged) return { updated: true, tenantName: cur.name, ownerEmail: cur.ownerEmail ?? "", previousEmail: cur.ownerEmail, emailChanged, planChanged } as const;
    const res = await tx.tenant.updateMany({
      where: { id: tenantId, status: "pending", deletedAt: null },
      data: { ...(emailChanged ? { ownerEmail: nextEmail } : {}), ...(planChanged ? { plan: changes.plan } : {}) },
    });
    if (res.count !== 1) return { updated: false } as const;
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: "applicant",
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_EDITED,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { source: "applicant_correction", ...(emailChanged ? { ownerEmailFrom: cur.ownerEmail, ownerEmailTo: nextEmail } : {}), ...(planChanged ? { planFrom: cur.plan, planTo: changes.plan } : {}) },
      },
    });
    return { updated: true, tenantName: cur.name, ownerEmail: emailChanged ? (nextEmail as string) : (cur.ownerEmail ?? ""), previousEmail: cur.ownerEmail, emailChanged, planChanged } as const;
  });
}
