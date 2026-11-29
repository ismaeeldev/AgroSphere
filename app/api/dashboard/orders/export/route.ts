import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { buildOrderListWhere } from "@/lib/orders/list-filters";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { localDateKey } from "@/lib/tz";
import {
  EXPORT_MAX_ROWS,
  checkExportRateLimit,
  countOrdersForExport,
  streamOrdersCsv,
} from "@/lib/orders/export-orders";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/export - Module 12.2 (SRS 3.14.2). Same role gate (ORDER_ROLES) and the
// SAME filter builder as the order list; streamed CSV (BOM, CRLF, formula-injection guard).
// Read-only, so no CSRF wrapper (nothing is mutated); the rate limit is the abuse control.
async function GETImpl(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  const tz = await getTenantTimezone(tenantId);
  const filters = buildOrderListWhere(tenantId, req.nextUrl.searchParams, tz);
  if (!filters.ok) return apiError(400, "validation_error", filters.message);

  const count = await countOrdersForExport(tenantId, filters.where);
  if (count === 0) return apiError(422, "no_orders", "No orders match the current filters, so there is nothing to export.");
  if (count > EXPORT_MAX_ROWS) {
    return apiError(
      413,
      "export_too_large",
      `${count.toLocaleString("en-US")} orders match - exports are limited to ${EXPORT_MAX_ROWS.toLocaleString("en-US")}. Narrow the date range and try again.`
    );
  }
  if (!(await checkExportRateLimit(tenantId, actor.id))) {
    return apiError(429, "rate_limited", "You've exported orders several times in the last few minutes. Please wait a bit and try again.", true);
  }

  const sp = req.nextUrl.searchParams;
  await writeTenantAudit(
    tenantId,
    { id: actor.id, name: actor.nameSnapshot },
    AUDIT_ACTIONS.ORDERS_EXPORTED,
    { type: "Tenant", id: tenantId },
    // The free-text search can contain a customer's name or email, so only its presence is recorded.
    { rows: count, view: sp.get("view") ?? "active", status: sp.get("status") ?? "all", from: sp.get("from") ?? null, to: sp.get("to") ?? null, hasSearch: !!sp.get("q")?.trim() },
  );

  const stamp = localDateKey(new Date(), tz);
  // C-004: the export uses the same view as the list (default "active" = non-terminal only). The view is named
  // in the filename and a header so an "active" slice is never mistaken for a full bookkeeping export.
  const viewName = sp.get("view") ?? "active";
  return new NextResponse(streamOrdersCsv(tenantId, filters.where, { timezone: tz }), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-${viewName}-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Export-Row-Count": String(count),
      "X-Export-View": viewName,
    },
  });
}

export const GET = withErrorHandling(GETImpl);
