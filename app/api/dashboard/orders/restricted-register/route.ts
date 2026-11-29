import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { localDateKey } from "@/lib/tz";
import { readRestrictedRegister, registerCsv } from "@/lib/orders/restricted-register";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/restricted-register?from=YYYY-MM-DD&to=YYYY-MM-DD - F-1377. CSV of every restricted-use line sold in the range
// (default: the last 365 days; at most 2 years per file). Same role gate as the order list; read-only; audited.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
async function getHandler(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const sp = req.nextUrl.searchParams;
  const now = new Date();
  const toStr = sp.get("to") ?? now.toISOString().slice(0, 10);
  const fromStr = sp.get("from") ?? new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 10);
  if (!DAY.test(toStr) || !DAY.test(fromStr)) return apiError(400, "validation_error", "Dates must be YYYY-MM-DD.");
  const from = new Date(fromStr + "T00:00:00Z");
  const to = new Date(new Date(toStr + "T00:00:00Z").getTime() + 86_400_000);
  if (!(from < to)) return apiError(400, "validation_error", "The start date must be before the end date.");
  if (to.getTime() - from.getTime() > 731 * 86_400_000) return apiError(400, "validation_error", "Choose a range of at most 2 years.");
  const tz = await getTenantTimezone(guard.tenantId);
  const { rows, truncated } = await readRestrictedRegister(guard.tenantId, from, to);
  if (truncated) return apiError(413, "export_too_large", "More than 50,000 lines match. Narrow the date range and try again.");
  await writeTenantAudit(guard.tenantId, { id: guard.actor.id, name: guard.actor.nameSnapshot }, AUDIT_ACTIONS.ORDERS_EXPORTED, { type: "Tenant", id: guard.tenantId }, { kind: "restricted_register", rows: rows.length, from: fromStr, to: toStr });
  return new NextResponse(registerCsv(rows, tz), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="restricted-use-register-${fromStr}_${toStr}-${localDateKey(now, tz)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export const GET = withErrorHandling(getHandler);
