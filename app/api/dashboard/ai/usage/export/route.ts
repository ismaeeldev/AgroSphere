import { NextResponse, type NextRequest } from "next/server";
import { withErrorHandling } from "@/lib/with-error-handling";
import { guardAiByokRoute } from "@/lib/ai/byok/route-guard";
import { loadMonthlyUsageRows, monthlyUsageCsv } from "@/lib/ai/byok/monthly-export";

// F-3014: GET /api/dashboard/ai/usage/export - the company's AI usage by month as CSV (rolled history + recent detail, demo excluded).
// Same read roles as the usage overview (owner, admin, finance). Read-only, so it is a GET with no CSRF token.
async function getHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "read");
  if (!g.ok) return g.response;
  const csv = monthlyUsageCsv(await loadMonthlyUsageRows(g.tenantId));
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ai-usage-monthly.csv"',
      "Cache-Control": "no-store",
    },
  });
}

export const GET = withErrorHandling(getHandler);
