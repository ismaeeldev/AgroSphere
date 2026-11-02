import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";

// GET /api/dashboard/low-stock-alerts - Module 12.2. Feeds the global low-stock banner: how many
// products currently sit below their threshold (open crossing events) and the id of the newest
// event. The banner stores the newest id it was dismissed at, so a LATER crossing re-shows it.
// Same roles as the Products page (product_manager / tenant_owner / tenant_admin).
const ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

export async function GET(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/products");
    tenantId = ctx.resolvedTenantId!;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const summary = await withTenantContext(tenantId, async (tx) => {
    const open = await tx.lowStockEvent.findMany({
      where: { tenantId, resolvedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
      take: 1000,
    });
    return { count: open.length, latestEventId: open[0]?.id ?? null };
  });
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}
