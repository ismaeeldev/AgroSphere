import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, apiError, ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { parseListParams } from "@/lib/dashboard-list-params";
import { INVOICE_SORTS, INVOICE_STATUSES, listInvoicesPage } from "@/lib/orders/invoice-list";
import { withErrorHandling } from "@/lib/with-error-handling";

export const INVOICES_PATH = "/dashboard/invoices";

// GET /api/dashboard/invoices - the tenant invoice register (read only, so no CSRF/audit). Same roles as the order detail
// page and the invoice download (owner, admin, order_manager, finance_manager); every plan (invoices are a baseline
// feature, SRS 3.14.3). ?page=&pageSize<=100&q=&sort=&dir=&status=&from=&to=; unknown sort/status are ignored, never
// interpolated. The PDF itself is produced by POST /api/dashboard/orders/[id]/invoice (the one generator).
async function GETImpl(req: NextRequest) {
  const guard = await guardOrdersRoute(req, INVOICES_PATH, ORDER_DETAIL_READ_ROLES);
  if (!guard.ok) return guard.response;
  const sp = req.nextUrl.searchParams;
  const lp = parseListParams(sp, { defaultSort: "createdAt", defaultDir: "desc", sorts: INVOICE_SORTS, statuses: INVOICE_STATUSES });
  const res = await listInvoicesPage(guard.tenantId, lp, sp, await getTenantTimezone(guard.tenantId));
  if (!res.ok) return apiError(400, "validation_error", res.message);
  return NextResponse.json(
    { invoices: res.rows, truncated: res.truncated, ...res.meta },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = withErrorHandling(GETImpl);
