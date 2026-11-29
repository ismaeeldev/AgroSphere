import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { getLowStockCount } from "@/lib/orders/low-stock-crossing";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/low-stock-alerts - Module 12.2. Feeds the global low-stock banner: how many
// products currently sit below their threshold (open crossing events) and the id of the newest
// event. The banner stores the newest id it was dismissed at, so a LATER crossing re-shows it.
// Same roles as the Products page (product_manager / tenant_owner / tenant_admin).
const ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

async function GETImpl(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/products");
    tenantId = ctx.resolvedTenantId!;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  // Count is LIVE from Product; the newest open event id is only the banner's dismissal key
  // (synthetic when no open event exists but products are low).
  const count = await getLowStockCount(tenantId);
  const latest =
    count > 0
      ? await withTenantContext(tenantId, (tx) =>
          tx.lowStockEvent.findFirst({ where: { tenantId, resolvedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
        )
      : null;
  const summary = { count, latestEventId: count > 0 ? (latest?.id ?? `live-${count}`) : null };
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
