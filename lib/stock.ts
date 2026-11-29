import { Prisma } from "@prisma/client";

// Module 6.4 (SRS 3.3.1a) — atomic, race-safe stock mechanics.
//
// CRITICAL CONTRACT, shared by every function in this file: each one takes an ALREADY-OPEN
// `tx: Prisma.TransactionClient` as its first parameter and NEVER opens its own transaction
// (no `prisma.$transaction`, no `withTenantContext`). The CALLER is responsible for already
// being inside a transaction where `app.tenant_id` has been set on that same connection (e.g.
// via `withTenantContext`, see lib/auth-db.ts) before calling any of these — Postgres Row-Level
// Security scopes rows by a session-local `app.tenant_id` setting, and that setting must exist
// on the SAME connection/transaction these raw queries run on. If this file opened its own
// transaction internally, (a) RLS would see no tenant context and silently return/affect zero
// rows, and (b) — the more severe reason, per the 6.4 spec — Module 6.5's `transitionOrderStatus`
// could not make `decrementStock` genuinely participate in ITS OWN surrounding transaction, so a
// later step failing and rolling back that order-status transaction would NOT roll back a stock
// decrement that had already independently committed, silently losing stock with no compensating
// order. Every function below is written so that never happens: it only ever runs raw SQL
// against the caller's `tx`.

function assertPositiveIntQty(qty: number): void {
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 2_147_483_647) {
    throw new Error(`Invalid stock quantity: ${qty} (must be a positive integer)`);
  }
}

/**
 * Atomically decrements `Product.stock` by `qty` and bumps `stockVersion`, but ONLY if sufficient
 * stock exists at the moment the UPDATE actually runs — a single conditional
 * `UPDATE ... WHERE id = :productId AND stock >= :qty`, never a `findUnique` followed by a
 * separate `update()` (that two-step read-then-write pattern is exactly the race this function
 * exists to prevent). Returns `{ success: false }` if the UPDATE affected zero rows (insufficient
 * stock at the moment of the attempt, or the product does not exist) — stock/stockVersion are
 * left byte-for-byte unchanged in that case, since the WHERE clause simply matched no row.
 *
 * Caller must invoke this inside a transaction where `app.tenant_id` is already set
 * (e.g. via `withTenantContext`), since this function performs a raw tenant-scoped UPDATE that
 * relies on RLS, and never opens its own transaction.
 *
 * The caller (Module 6.5's `transitionOrderStatus`) is responsible for transitioning the Order to
 * `payment_confirmed_oversold` when this returns `{ success: false }` — this function has no
 * knowledge of Order at all, it only performs the atomic decrement and reports success/failure.
 */
export async function decrementStock(
  tx: Prisma.TransactionClient,
  productId: string,
  qty: number,
  meta: StockMeta = {}
): Promise<{ success: boolean }> {
  assertPositiveIntQty(qty);
  const rows = await tx.$queryRaw<{ tenantId: string; stock: number }[]>`
    UPDATE "Product"
    SET stock = stock - ${qty}, "stockVersion" = "stockVersion" + 1
    WHERE id = ${productId} AND stock >= ${qty}
    RETURNING "tenantId", stock
  `;
  if (rows.length === 1) await logStockMovement(tx, { tenantId: rows[0].tenantId, productId, delta: -qty, balanceAfter: rows[0].stock, reason: meta.reason ?? "sale", orderId: meta.orderId });
  return { success: rows.length === 1 };
}

/**
 * Mirror of `decrementStock` for cancellation/refund — atomically adds `qty` back to
 * `Product.stock` and bumps `stockVersion`. Unconditional (no "insufficient" case exists for
 * restoring stock), but still uses the same `stockVersion`-guarded raw UPDATE pattern for
 * consistency with `decrementStock`.
 *
 * Caller must invoke this inside a transaction where `app.tenant_id` is already set
 * (e.g. via `withTenantContext`), since this function performs a raw tenant-scoped UPDATE that
 * relies on RLS, and never opens its own transaction.
 */
export async function restoreStock(
  tx: Prisma.TransactionClient,
  productId: string,
  qty: number,
  meta: StockMeta = {}
): Promise<void> {
  assertPositiveIntQty(qty);
  const rows = await tx.$queryRaw<{ tenantId: string; stock: number }[]>`
    UPDATE "Product"
    SET stock = stock + ${qty}, "stockVersion" = "stockVersion" + 1
    WHERE id = ${productId}
    RETURNING "tenantId", stock
  `;
  if (rows.length !== 1) {
    throw new Error(`restoreStock: product ${productId} not found (affected ${rows.length} rows)`);
  }
  await logStockMovement(tx, { tenantId: rows[0].tenantId, productId, delta: qty, balanceAfter: rows[0].stock, reason: meta.reason ?? "order_restored", orderId: meta.orderId });
}

/** F-1306: what caused a stock change (kept optional so every existing caller still works; unknown cause is recorded as sale / order_restored). */
export type StockReason = "sale" | "order_restored" | "restock" | "count" | "correction" | "damage" | "theft" | "expired" | "returned" | "other";
export interface StockMeta { orderId?: string; reason?: StockReason }
export const MANUAL_STOCK_REASONS: readonly StockReason[] = ["restock", "count", "correction", "damage", "theft", "expired", "returned", "other"];

/** Appends one ledger row in the caller's transaction (RLS-scoped). Never throws away a stock change: a failed ledger write rolls the whole transaction back. */
export async function logStockMovement(
  tx: Prisma.TransactionClient,
  m: { tenantId: string; productId: string; delta: number; balanceAfter: number; reason: StockReason; orderId?: string; note?: string | null; actorUserId?: string | null; actorName?: string | null }
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "StockMovement" ("id","tenantId","productId","delta","balanceAfter","reason","note","orderId","actorUserId","actorName","createdAt")
    VALUES (gen_random_uuid()::text, ${m.tenantId}, ${m.productId}, ${m.delta}, ${m.balanceAfter}, ${m.reason}, ${m.note ?? null}, ${m.orderId ?? null}, ${m.actorUserId ?? null}, ${m.actorName ?? null}, clock_timestamp())`; // clock_timestamp: rows of one transaction keep their order
}

/**
 * Regulatory-standing-revocation cascade (SRS 3.3.2 / 5.14.3's eventual trigger) — deactivates
 * every `restricted_use` product that is currently `isActive = true` for the given tenant, and
 * ONLY that tenant's restricted_use products (general_use products, and every OTHER tenant's
 * restricted_use products, are left untouched).
 *
 * This sub-module (6.4) builds and exports this function; it does NOT build the reset-trigger
 * itself. SRS 5.14.3's module (Tenant.regulatoryReviewStatus reset workflow, not yet built) is
 * the expected future caller — that module's own transaction (resetting
 * Tenant.regulatoryReviewStatus) is expected to call this function as ONE step of its own larger
 * atomic status-change transaction, which is exactly why this function accepts an injected `tx`
 * and never opens its own. Sending the Resend notification is the CALLER's responsibility, and
 * must happen AFTER the caller's transaction commits, never from inside this function (same
 * external-call-outside-the-transaction rule established during Module 5.2's audit) — a Resend
 * API call made from inside an open DB transaction would hold that transaction open for the
 * duration of an external network call, and a notification sent before commit could reference a
 * change that a later rollback then undoes.
 *
 * Caller must invoke this inside a transaction where `app.tenant_id` is already set
 * (e.g. via `withTenantContext`), since this function performs a raw tenant-scoped UPDATE that
 * relies on RLS, and never opens its own transaction.
 */
export async function deactivateRestrictedProductsForTenant(
  tx: Prisma.TransactionClient,
  tenantId: string
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "Product"
    SET "isActive" = false
    WHERE "tenantId" = ${tenantId} AND "regulatoryClass" = 'restricted_use' AND "isActive" = true
  `;
}
