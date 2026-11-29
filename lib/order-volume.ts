import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// The ONLY function in this codebase permitted to import platform-analytics-db.ts. One grouped
// COUNT query for the whole batch — never a per-tenant loop (a paginated tenant list always
// benefits from the batched form). Returns 0 for any tenantId with no orders, since GROUP BY
// naturally omits zero-count groups.
/** The platform user viewing the data (SA-A-08). Omitted only by system callers (jobs); every page view passes the signed-in admin. */
export interface ReadActor {
  id: string | null;
  name: string;
}

// SA-A-08: each cross-tenant read is attributed to the admin who looked (actorUserId + name), and an identical read by the same admin inside
// 60 s (a page refresh) is not logged twice. Previously every tenants-list view wrote 2-3 rows with actorUserId = null.
const READ_AUDIT_DEDUPE_MS = 60_000;
export async function auditPlatformRead(fn: string, metadata: Record<string, unknown>, actor?: ReadActor | null): Promise<void> {
  const meta = { fn, ...metadata };
  await withPlatformContext(async (tx) => {
    if (actor?.id) {
      const dup = await tx.auditLog.findFirst({
        where: { actorUserId: actor.id, action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY, createdAt: { gte: new Date(Date.now() - READ_AUDIT_DEDUPE_MS) }, metadata: { equals: meta as never } },
        select: { id: true },
      });
      if (dup) return;
    }
    await tx.auditLog.create({
      data: {
        actorUserId: actor?.id ?? null,
        actorNameSnapshot: actor ? actor.name : `system:${fn}`,
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY,
        targetType: "Tenant",
        targetId: null,
        metadata: meta as never,
      },
    });
  });
}

export async function getOrderVolumesForTenants(
  tenantIds: string[],
  actor?: ReadActor | null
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
  await auditPlatformRead("getOrderVolumesForTenants", { tenantIds, count: tenantIds.length }, actor);

  return counts;
}

// SRS 2.2.2 "last active": the most recent of (a) the tenant's newest order (any status) and (b) the newest non-impersonation dashboard sign-in
// of a tenant staff-role user (Session has no createdAt column, so creation is derived as expires - 30d, the fixed session lifetime - the same
// documented proxy getDormantTenantCount uses). One batched BYPASSRLS query for the whole page, never per-row; the audit row is written once
// for the batch. Returns null for a tenant with neither signal (a never-used account) - rendered as "Never".
export async function getLastActiveForTenants(tenantIds: string[], actor?: ReadActor | null): Promise<Record<string, Date | null>> {
  const out: Record<string, Date | null> = {};
  for (const id of tenantIds) out[id] = null;
  if (tenantIds.length === 0) return out;
  const rows = await platformAnalyticsDb.$queryRaw<{ tenantId: string; lastActive: Date | null }[]>`
    SELECT t."id" AS "tenantId", GREATEST(
      (SELECT max(o."createdAt") FROM "Order" o WHERE o."tenantId" = t."id"),
      (SELECT max(s."expires" - interval '30 days') FROM "Session" s JOIN "User" u ON u."id" = s."userId"
        WHERE u."tenantId" = t."id" AND s."isImpersonation" = false
          AND u."roles" && ARRAY['tenant_owner', 'tenant_admin', 'order_manager', 'finance_manager', 'product_manager', 'content_manager', 'field_officer']::"Role"[])
    ) AS "lastActive"
    FROM "Tenant" t WHERE t."id" = ANY(${tenantIds}::text[])`;
  for (const r of rows) out[r.tenantId] = r.lastActive ? new Date(r.lastActive) : null;
  await auditPlatformRead("getLastActiveForTenants", { count: tenantIds.length }, actor);
  return out;
}

// SA-042: dispute rate per tenant = orders carrying a dispute (disputeReason set by the charge.dispute handler) / all orders that reached payment.
// One batched BYPASSRLS query, audited once. Rate is null when the tenant has no paid orders.
export interface DisputeStat { paidOrders: number; disputed: number; rate: number | null }
export async function getDisputeRatesForTenants(tenantIds: string[], actor?: ReadActor | null): Promise<Record<string, DisputeStat>> {
  const out: Record<string, DisputeStat> = {};
  for (const id of tenantIds) out[id] = { paidOrders: 0, disputed: 0, rate: null };
  if (tenantIds.length === 0) return out;
  const rows = await platformAnalyticsDb.$queryRaw<{ tenantId: string; paid: bigint; disputed: bigint }[]>`
    SELECT "tenantId",
           COUNT(*) FILTER (WHERE "status" NOT IN ('pending','cancelled','payment_failed'))::bigint AS paid,
           COUNT(*) FILTER (WHERE "disputeReason" IS NOT NULL)::bigint AS disputed
    FROM "Order" WHERE "tenantId" = ANY(${tenantIds}::text[]) GROUP BY "tenantId"`;
  for (const r of rows) {
    const paid = Number(r.paid), disputed = Number(r.disputed);
    out[r.tenantId] = { paidOrders: paid, disputed, rate: paid > 0 ? disputed / paid : null };
  }
  await auditPlatformRead("getDisputeRatesForTenants", { count: tenantIds.length }, actor);
  return out;
}
