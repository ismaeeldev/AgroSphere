import { withTenantContext } from "@/lib/auth-db";

// F-1318/F-1733: a record of who was sent a recall notice for a lot and when (customer id only). The count shows on the recall report.
export async function recordRecallNotices(tenantId: string, lot: string, outcomes: { customerId: string | null; ok: boolean }[]): Promise<void> {
  if (outcomes.length === 0) return;
  await withTenantContext(tenantId, (tx) => tx.recallNoticeLog.createMany({ data: outcomes.map((o) => ({ tenantId, lot, customerId: o.customerId, ok: o.ok })) }));
}

export interface RecallNoticeSummary { notifiedCustomers: number; lastSentAt: Date | null; notifiedIds: Set<string> }

/** Distinct customers successfully notified about this lot (case-insensitive) and when the latest notice went out. */
export async function readRecallNoticeSummary(tenantId: string, lot: string): Promise<RecallNoticeSummary> {
  const rows = await withTenantContext(tenantId, (tx) => tx.recallNoticeLog.findMany({ where: { tenantId, lot: { equals: lot, mode: "insensitive" }, ok: true }, select: { customerId: true, sentAt: true } }));
  const ids = new Set<string>();
  let last: Date | null = null;
  for (const r of rows) {
    if (r.customerId) ids.add(r.customerId);
    if (!last || r.sentAt > last) last = r.sentAt;
  }
  return { notifiedCustomers: ids.size, lastSentAt: last, notifiedIds: ids };
}
