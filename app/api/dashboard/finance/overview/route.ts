import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { requirePlan } from "@/lib/guards/require-plan";
import { FINANCE_PATH, FINANCE_ROLES } from "@/lib/finance/route-guard";
import { getFinanceOverview, parseFinanceRange } from "@/lib/finance/queries";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?range=7d|30d|90d|ytd — the Finance page's date-range re-fetch (stat tiles + revenue chart
// + Top-Selling Products). Same guard split as the page: ROLE-ONLY route guard (no minimumPlan —
// the basic view is universal per SRS 3.5.3), and the Standard+ Top-Selling Products data is
// included only when the in-page-style requirePlan boolean check passes, so a Startup tenant can
// never pull Standard+ data through this API either.
async function GETImpl(req: NextRequest) {
  let ctx: GuardContext;
  try {
    ctx = await guardDashboardRoute(FINANCE_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, FINANCE_PATH);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = ctx.resolvedTenantId!;
  const range = parseFinanceRange(req.nextUrl.searchParams.get("range"));
  const isStandardPlus = await requirePlan(tenantId, "standard");
  const overview = await getFinanceOverview(tenantId, range, { includeTopProducts: isStandardPlus });
  return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
