import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { lockProductStocks, reconcileLowStockCrossings } from "@/lib/orders/low-stock-crossing";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;
const MAX_STOCK = 2_147_483_647;

// Module 6.4 — Restock quick-action: a DIRECT absolute SET of Product.stock (not a
// delta/increment relative to current value), per the UI Reference's "pre-filled with current
// stock, the tenant edits and saves" framing ("received a new shipment, update quantities").
// This is a last-write-wins operation — a deliberate, low-severity limitation, NOT the
// checkout-race path decrementStock/restoreStock (lib/stock.ts) exist to protect. Restock is a
// manual, infrequent staff action, not a high-contention path, so no optimistic-lock check is
// added here; stockVersion is still incremented for consistency with the other stock-mutating
// paths. Must NEVER touch archivedAt/isActive — restocking is purely a stock-quantity change, and
// an archived/inactive product can still be restocked without silently reactivating it.
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      [...ALLOWED_ROLES],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/products"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const rawStock = body?.stock;

  // Server validates integer >= 0 BEFORE the query runs — a clean 400, not a raw DB error
  // surfaced from the `Product_stock_non_negative` CHECK constraint.
  // Upper bound = Postgres int4 max (Product.stock is `Int`) — without it an over-large value
  // passes this check and then surfaces as a raw 500 "integer out of range" from the UPDATE.
  if (typeof rawStock !== "number" || !Number.isInteger(rawStock) || rawStock < 0 || rawStock > MAX_STOCK) {
    return NextResponse.json(
      { error: "validation_error", message: `Stock must be a whole number from 0 to ${MAX_STOCK}.`, retryable: false },
      { status: 400 }
    );
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) return { kind: "not_found" as const };

    // Module 12.2: caller-level low-stock crossing detection (never inside lib/stock.ts primitives).
    const stockBefore = await lockProductStocks(tx, tenantId, [id]);
    await tx.$executeRaw`
      UPDATE "Product"
      SET stock = ${rawStock}, "stockVersion" = "stockVersion" + 1
      WHERE id = ${id} AND "tenantId" = ${tenantId}
    `;
    await reconcileLowStockCrossings(tx, tenantId, [id], { source: "restock", previousStock: stockBefore });
    const updated = await tx.product.findUnique({
      where: { id },
      select: { id: true, stock: true, stockVersion: true },
    });
    return { kind: "updated" as const, product: updated };
  });

  if (result.kind === "not_found") {
    return NextResponse.json(
      { error: "not_found", message: "Product not found.", retryable: false },
      { status: 404 }
    );
  }
  return NextResponse.json({ product: result.product });
}

export const PATCH = withCsrfCheck(null, patchHandler);
