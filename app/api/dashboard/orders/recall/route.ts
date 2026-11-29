import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { LOT_PATTERN, readRecall, recallCsv } from "@/lib/orders/recall-report";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { readRecallNoticeSummary } from "@/lib/orders/recall-notice-log";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/recall?lot=ABC123 - F-1001. CSV of every order line that received that lot (buyer, address, quantity), for a
// manufacturer recall. Same role gate as the order list; read-only; audited.
async function getHandler(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const lot = (req.nextUrl.searchParams.get("lot") ?? "").trim();
  if (!LOT_PATTERN.test(lot)) return apiError(400, "validation_error", "Enter the lot or batch number exactly as printed on the pack.");
  const tz = await getTenantTimezone(guard.tenantId);
  const { rows, truncated } = await readRecall(guard.tenantId, lot);
  if (truncated) return apiError(413, "export_too_large", "More than 20,000 lines match this lot. Contact support.");
  await writeTenantAudit(guard.tenantId, { id: guard.actor.id, name: guard.actor.nameSnapshot }, AUDIT_ACTIONS.ORDERS_EXPORTED, { type: "Tenant", id: guard.tenantId }, { kind: "recall_report", rows: rows.length });
  const notice = await readRecallNoticeSummary(guard.tenantId, lot);
  return new NextResponse(recallCsv(rows, tz, notice.notifiedIds), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="recall-lot-${lot.replace(/[^A-Za-z0-9_-]/g, "_")}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Recall-Notified-Customers": String(notice.notifiedCustomers),
    },
  });
}
export const GET = withErrorHandling(getHandler);
