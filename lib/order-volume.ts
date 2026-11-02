import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// The ONLY function in this codebase permitted to import platform-analytics-db.ts. One grouped
// COUNT query for the whole batch — never a per-tenant loop (a paginated tenant list always
// benefits from the batched form). Returns 0 for any tenantId with no orders, since GROUP BY
// naturally omits zero-count groups.
export async function getOrderVolumesForTenants(
  tenantIds: string[]
): Promise<Record<string, number>> {
  if (tenantIds.length === 0) return {};

  const rows = await platformAnalyticsDb.order.groupBy({
    by: ["tenantId"],
    where: { tenantId: { in: tenantIds } },
    _count: { _all: true },
  });

  const counts: Record<string, number> = {};
  for (const id of tenantIds) counts[id] = 0;
  for (const row of rows) counts[row.tenantId] = row._count._all;

  // Audited as exactly ONE AuditLog row per call, never one per tenant. targetId stays null
  // (AuditLog.targetId is a single-entity FK-shaped value across every action type in this
  // project, per SRS 2.7.1's per-tenant filterability requirement) — the full covered-tenant set
  // lives in metadata.tenantIds instead, which keeps this log both platform-wide-filterable by
  // action type AND still recording exactly which tenants a given call covered.
  await withPlatformContext(async (tx) => {
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: "system:getOrderVolumesForTenants",
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY,
        targetType: "Tenant",
        targetId: null,
        metadata: { tenantIds, count: tenantIds.length },
      },
    });
  });

  return counts;
}
