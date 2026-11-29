import { NextRequest } from "next/server";
import { exportCsvStream, parseExportFilters } from "@/lib/product-import/csv-out";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { checkProductExportRateLimit } from "@/lib/product-import/rate-limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 12.1 - GET /api/dashboard/products/export. Same filter params as the Product list
// (search, category, status, stock, regulatory). Streams the CSV page by page (cursor pagination).
async function GETImpl(req: NextRequest) {
  const g = await guardImportRoute(req, "/dashboard/products/export");
  if (!g.ok) return g.response;
  if (!(await checkProductExportRateLimit(g.tenantId, g.userId))) {
    return apiError(429, "rate_limited", "You've exported the catalog several times in the last few minutes. Please wait a bit and try again.", true);
  }
  const filters = parseExportFilters(new URL(req.url).searchParams);
  await withTenantContext(g.tenantId, (tx) =>
    tx.auditLog.create({
      data: { actorUserId: g.userId, actorNameSnapshot: g.userName, tenantId: g.tenantId, action: AUDIT_ACTIONS.PRODUCTS_EXPORTED, targetType: "Tenant", targetId: g.tenantId, metadata: { ...filters } },
    }),
  ).catch(() => undefined);
  return new Response(exportCsvStream(g.tenantId, filters), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="products-export.csv"', "Cache-Control": "no-store" },
  });
}

export const GET = withErrorHandling(GETImpl);
