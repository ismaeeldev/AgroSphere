import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { detectZeroToPositive, signalRestocked } from "@/lib/stock-watch/crossing";
import { lockProductStocks, reconcileLowStockCrossings } from "@/lib/orders/low-stock-crossing";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { MANUAL_STOCK_REASONS, logStockMovement, type StockReason } from "@/lib/stock";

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
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null };
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  let rawStock = body?.stock;
  const rawDelta = body?.delta;
  const expectedStock = body?.expectedStock;
  if (expectedStock !== undefined && (typeof expectedStock !== "number" || !Number.isInteger(expectedStock))) {
    return NextResponse.json({ error: "validation_error", message: "expectedStock must be a whole number.", retryable: false }, { status: 400 });
  }
  if (rawDelta !== undefined) {
    if (typeof rawDelta !== "number" || !Number.isInteger(rawDelta) || rawDelta < 1 || rawDelta > MAX_STOCK) {
      return NextResponse.json({ error: "validation_error", message: "delta must be a positive whole number.", retryable: false }, { status: 400 });
    }
    rawStock = 0; // placeholder; computed under the row lock below
  }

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

  // F-1307: every manual change carries a reason (default: restock for a delta, correction for an absolute set) and an optional note.
  const rawReason = body?.reason;
  if (rawReason !== undefined && !(MANUAL_STOCK_REASONS as readonly unknown[]).includes(rawReason)) {
    return NextResponse.json({ error: "validation_error", message: "Choose a valid reason for the stock change.", retryable: false }, { status: 400 });
  }
  const reason: StockReason = (rawReason as StockReason | undefined) ?? (rawDelta !== undefined ? "restock" : "correction");
  const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 200) : null;
  if (rawDelta !== undefined && ["damage", "theft", "expired"].includes(reason)) {
    return NextResponse.json({ error: "validation_error", message: "Use a set quantity (not an addition) to record damaged, stolen or expired stock.", retryable: false }, { status: 400 });
  }
  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true, archivedAt: true } });
    if (!existing) return { kind: "not_found" as const };
    if (existing.archivedAt) return { kind: "archived" as const };

    // Module 12.2: caller-level low-stock crossing detection (never inside lib/stock.ts primitives).
    const stockBefore = await lockProductStocks(tx, tenantId, [id]);
    const current = stockBefore.get(id) ?? 0;
    if (expectedStock !== undefined && expectedStock !== current) return { kind: "stock_changed" as const, stock: current };
    const newStock: number = rawDelta !== undefined ? current + rawDelta : rawStock;
    if (newStock > MAX_STOCK) return { kind: "too_large" as const };
    await tx.$executeRaw`
      UPDATE "Product"
      SET stock = ${newStock}, "stockVersion" = "stockVersion" + 1
      WHERE id = ${id} AND "tenantId" = ${tenantId}
    `;
    if (newStock !== current) await logStockMovement(tx, { tenantId, productId: id, delta: newStock - current, balanceAfter: newStock, reason, note, actorUserId: actor.id, actorName: actor.name ?? actor.email ?? "staff" });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.PRODUCT_STOCK_ADJUSTED, targetType: "Product", targetId: id, metadata: { previousStock: current, newStock } },
    });
    await reconcileLowStockCrossings(tx, tenantId, [id], { source: "restock", previousStock: stockBefore });
    // Module 12.5: back-in-stock crossing (0 -> positive), same row lock as the write.
    const crossed = await detectZeroToPositive(tx, tenantId, stockBefore, [id]);
    const updated = await tx.product.findUnique({
      where: { id },
      select: { id: true, stock: true, stockVersion: true },
    });
    return { kind: "updated" as const, product: updated, crossed };
  });

  if (result.kind === "not_found") {
    return NextResponse.json(
      { error: "not_found", message: "Product not found.", retryable: false },
      { status: 404 }
    );
  }
  if (result.kind === "stock_changed") {
    return NextResponse.json({ error: "stock_changed", message: "Stock changed since you loaded it.", stock: result.stock, retryable: true }, { status: 409 });
  }
  if (result.kind === "too_large") {
    return NextResponse.json({ error: "validation_error", message: `Stock must be a whole number from 0 to ${MAX_STOCK}.`, retryable: false }, { status: 400 });
  }
  if (result.kind === "archived") {
    return NextResponse.json(
      { error: "product_archived", message: "Archived products cannot be restocked.", retryable: false },
      { status: 409 }
    );
  }
  if (result.crossed.length) await signalRestocked(tenantId, result.crossed);
  return NextResponse.json({ product: result.product });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
