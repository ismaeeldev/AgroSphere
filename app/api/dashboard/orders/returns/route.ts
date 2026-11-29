import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { listReturnRequests } from "@/lib/returns/server";
import { RETURN_STATUSES, type ReturnStatus } from "@/lib/store-policies/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/returns?status= - SF2 returns queue. Same roles as Orders (order_manager, tenant_owner, tenant_admin).
async function GETImpl(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/returns", ORDER_DETAIL_READ_ROLES); // F-411: finance_manager may READ the queue (it issues the refunds); decisions stay with ORDER_ROLES
  if (!guard.ok) return guard.response;
  const s = req.nextUrl.searchParams.get("status");
  const status = s && (RETURN_STATUSES as readonly string[]).includes(s) ? (s as ReturnStatus) : null;
  return NextResponse.json({ requests: await listReturnRequests(guard.tenantId, status) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
