import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/products/[id]/stock-history - F-1306. The last 100 stock movements of one product (sale, restore, restock, count, damage ...),
// newest first. Read-only, same roles as the restock action.
const ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;
async function getHandler(req: NextRequest, ...args: unknown[]) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/products");
    tenantId = ctx.resolvedTenantId!;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
  const rows = await withTenantContext(tenantId, async (tx) => {
    const p = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!p) return null;
    return tx.stockMovement.findMany({ where: { tenantId, productId: id }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, delta: true, balanceAfter: true, reason: true, note: true, orderId: true, actorName: true, createdAt: true } });
  });
  if (!rows) return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
  return NextResponse.json({ movements: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) }, { headers: { "Cache-Control": "private, no-store" } });
}
export const GET = withErrorHandling(getHandler);
