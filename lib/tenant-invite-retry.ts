import { withPlatformContext } from "@/lib/auth-db";
import { sendTenantInviteEmail } from "@/lib/notifications/tenant-applicant";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// F-630: when the owner invite email failed at approval, retry it automatically on a stateless backoff ladder instead of waiting for a human.
// The job runs every 15 minutes; a tenant is retried only when the age of its failure sits in one of these windows (minutes since the failure),
// so there are at most 6 automatic attempts over 3 days, then it stays on the Super Admin bell and the "invite failed" filter for a person.
export const INVITE_RETRY_WINDOWS_MIN: ReadonlyArray<readonly [number, number]> = [[10, 25], [60, 75], [240, 255], [720, 735], [1440, 1455], [4320, 4335]];
export const INVITE_RETRY_MAX_AGE_MIN = 4335;

export function inviteRetryDue(failedAt: Date, now: Date): boolean {
  const ageMin = (now.getTime() - failedAt.getTime()) / 60_000;
  return INVITE_RETRY_WINDOWS_MIN.some(([from, to]) => ageMin >= from && ageMin < to);
}

export type InviteRetryResult = { checked: number; sent: number; failed: number };

export async function retryFailedInvites(now: Date = new Date(), send: typeof sendTenantInviteEmail = sendTenantInviteEmail): Promise<InviteRetryResult> {
  const since = new Date(now.getTime() - INVITE_RETRY_MAX_AGE_MIN * 60_000);
  const rows = await withPlatformContext((tx) =>
    tx.tenant.findMany({
      where: { inviteEmailFailedAt: { not: null, gte: since }, status: "active", deletedAt: null, hardDeletedAt: null },
      select: { id: true, subdomain: true, ownerEmail: true, ownerName: true, inviteEmailFailedAt: true },
      take: 200,
    })
  );
  const out: InviteRetryResult = { checked: 0, sent: 0, failed: 0 };
  for (const t of rows) {
    if (!t.inviteEmailFailedAt || !t.ownerEmail || !t.ownerName || !inviteRetryDue(t.inviteEmailFailedAt, now)) continue;
    out.checked++;
    try {
      await send({ tenantId: t.id, subdomain: t.subdomain, ownerEmail: t.ownerEmail, ownerName: t.ownerName });
      await withPlatformContext(async (tx) => {
        await tx.tenant.update({ where: { id: t.id }, data: { inviteEmailFailedAt: null } });
        await tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "system", tenantId: null, action: AUDIT_ACTIONS.TENANT_INVITE_RESENT, targetType: "Tenant", targetId: t.id, metadata: { ownerEmail: t.ownerEmail, automatic: true } } });
      });
      out.sent++;
    } catch (err) {
      // inviteEmailFailedAt keeps its ORIGINAL time on purpose: the next ladder rung is measured from the first failure.
      console.error(`[invite-retry] tenant ${t.id} failed:`, err);
      out.failed++;
    }
  }
  return out;
}
