import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { writeOutbox } from "@/lib/notifications/outbox";
import { evidenceReminderStage } from "@/lib/disputes-evidence-stage";

// F-462: hourly. For every open dispute whose evidence deadline is within 3 days, queue ONE reminder per stage (3 days, 1 day) to the owner, admins and finance
// managers through the notification outbox (dedupe key per order and stage, so reruns and retries never double-send).
export async function listDisputeReminderTenantIds(): Promise<string[]> {
  const rows = await prisma.tenant.findMany({ where: { status: { in: ["active", "suspended"] }, deletedAt: null }, select: { id: true } });
  return rows.map((r) => r.id);
}

export async function runDisputeRemindersForTenant(tenantId: string, now: Date = new Date()): Promise<{ queued: number }> {
  const horizon = new Date(now.getTime() + 72 * 3_600_000);
  const data = await withTenantContext(tenantId, async (tx) => {
    const orders = await tx.order.findMany({
      where: { tenantId, disputeOutcome: null, disputeEvidenceDueBy: { gt: now, lte: horizon } },
      select: { id: true, currency: true, disputeAmount: true, disputeReason: true, disputeEvidenceDueBy: true, tenant: { select: { name: true } } },
      take: 200,
    });
    if (orders.length === 0) return null;
    const staff = await tx.user.findMany({ where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "finance_manager"] } }, select: { email: true } });
    return { orders, staffEmails: staff.map((s) => s.email) };
  });
  if (!data || data.staffEmails.length === 0) return { queued: 0 };
  let queued = 0;
  for (const o of data.orders) {
    const stage = evidenceReminderStage(o.disputeEvidenceDueBy, now);
    if (!stage) continue;
    const ok = await writeOutbox({
      tenantId,
      kind: "dispute_email",
      dedupeKey: `dispute-reminder:${o.id}:${stage}`,
      payload: { staffEmails: data.staffEmails, tenantName: o.tenant.name, orderId: o.id, kind: stage, amount: o.disputeAmount === null ? null : Number(o.disputeAmount), currency: o.currency, reason: o.disputeReason ?? null, evidenceDueBy: o.disputeEvidenceDueBy?.toISOString() ?? null },
    });
    if (ok) queued++;
  }
  return { queued };
}
