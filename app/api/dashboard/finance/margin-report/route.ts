import { getTenantTimezone } from "@/lib/tenant-timezone";
import { zonedMidnightUtc } from "@/lib/tz";
import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { FINANCE_PATH, FINANCE_ROLES } from "@/lib/finance/route-guard";
import { TAX_REPORT_MAX_MONTHS } from "@/lib/finance/tax-report";
import { readMarginReport, marginReportCsv } from "@/lib/finance/margin-report";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/finance/margin-report?from=YYYY-MM-DD&to=YYYY-MM-DD - F-1310. CSV gross-margin report by month and currency (default: the last 12 months,
// at most 36). Finance roles only; read-only; audited.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
async function getHandler(req: NextRequest) {
  let ctx: GuardContext;
  try {
    ctx = await guardDashboardRoute(FINANCE_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, FINANCE_PATH);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = ctx.resolvedTenantId!;
  const sp = req.nextUrl.searchParams;
  const now = new Date();
  const toStr = sp.get("to") ?? now.toISOString().slice(0, 10);
  const fromStr = sp.get("from") ?? new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 10);
  const bad = (message: string) => NextResponse.json({ error: "validation_error", message, retryable: false }, { status: 400 });
  if (!DAY.test(fromStr) || !DAY.test(toStr)) return bad("Dates must be YYYY-MM-DD.");
  // PAY-9: the dates are the store's LOCAL calendar days (same as Finance / Analytics / the order CSV), not UTC days.
  const tz = await getTenantTimezone(tenantId);
  const [fy, fm, fd] = fromStr.split("-").map(Number);
  const [ty, tm, td] = toStr.split("-").map(Number);
  const from = zonedMidnightUtc(fy, fm, fd, tz);
  const to = zonedMidnightUtc(ty, tm, td + 1, tz);
  if (!(from < to)) return bad("The start date must be before the end date.");
  if (to.getTime() - from.getTime() > TAX_REPORT_MAX_MONTHS * 31 * 86_400_000) return bad(`Choose a range of at most ${TAX_REPORT_MAX_MONTHS} months.`);
  const rows = await readMarginReport(tenantId, from, to, tz);
  const actor = ctx.session?.user as { id?: string; name?: string | null } | undefined;
  await writeTenantAudit(tenantId, { id: actor?.id ?? "", name: actor?.name ?? "Finance" }, AUDIT_ACTIONS.ORDERS_EXPORTED, { type: "Tenant", id: tenantId }, { kind: "margin_report", rows: rows.length, from: fromStr, to: toStr });
  return new NextResponse(marginReportCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="margin-${fromStr}_${toStr}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export const GET = withErrorHandling(getHandler);
