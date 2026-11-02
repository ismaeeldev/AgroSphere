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
  qty: number
): Promise<{ success: boolean }> {
  const affected = await tx.$executeRaw`
    UPDATE "Product"
    SET stock = stock - ${qty}, "stockVersion" = "stockVersion" + 1
    WHERE id = ${productId} AND stock >= ${qty}
  `;
  return { success: affected === 1 };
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
  qty: number
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "Product"
    SET stock = stock + ${qty}, "stockVersion" = "stockVersion" + 1
    WHERE id = ${productId}
  `;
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
