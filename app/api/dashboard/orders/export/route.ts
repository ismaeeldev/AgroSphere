import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { buildOrderListWhere } from "@/lib/orders/list-filters";
import {
  EXPORT_MAX_ROWS,
  checkExportRateLimit,
  countOrdersForExport,
  streamOrdersCsv,
} from "@/lib/orders/export-orders";

// GET /api/dashboard/orders/export - Module 12.2 (SRS 3.14.2). Same role gate (ORDER_ROLES) and the
// SAME filter builder as the order list; streamed CSV (BOM, CRLF, formula-injection guard).
// Read-only, so no CSRF wrapper (nothing is mutated); the rate limit is the abuse control.
export async function GET(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  const filters = buildOrderListWhere(tenantId, req.nextUrl.searchParams);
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

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(streamOrdersCsv(tenantId, filters.where), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Export-Row-Count": String(count),
    },
  });
}
