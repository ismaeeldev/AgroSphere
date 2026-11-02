import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { VISIBLE_PRODUCT, formatPrice } from "@/lib/storefront/home-catalog";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { validateProductForCartTx, type CartProductSnapshot } from "@/lib/storefront/product-actions";
import { deriveSmartTags, type CartRole, type CartStrength } from "@/lib/cart/smart-tags";

// ============================================================================================
// Module 7.4 — the server-persisted cart (SRS 4.3.3), replacing the client-only CartContext state.
//
// Every query here runs inside withTenantContext (Cart has direct-tenantId RLS, CartItem has the
// join-based policy via Cart.tenantId) — never a bare Prisma call.
//
// Identity: a CartOwner is EITHER a logged-in storefront customer (customerId = User.id, as
// resolved by lib/storefront/customer-session.ts — the caller guarantees it belongs to this
// tenant) OR a guest (anonymousId = lib/guest-identity.ts's verified cookie UUID). Never both.
//
// CONCURRENCY CONTRACT
//  - getCart's find-or-create is an atomic `cart.upsert` on the (tenantId, customerId) /
//    (tenantId, anonymousId) unique keys — Prisma emits a native INSERT ... ON CONFLICT for it
//    (see upsertCartId for the non-empty-update requirement), so two simultaneous
//    first-add-to-cart calls from a brand-new guest can never create two Cart rows. Belt and
//    braces: should a future Prisma version ever downgrade it to a read-then-write upsert, the
//    unique index still rejects the duplicate with P2002, which withCartRetry turns into a retry.
//  - addToCart's line write is ONE statement (INSERT ... ON CONFLICT DO UPDATE SET quantity =
//    LEAST(quantity + n, stock)), so a double-clicked Add to Cart serialises on the row lock and
//    the stored quantity can never exceed the stock read by the call that wrote it.
//  - updateCartItemQuantity is plain LAST-WRITE-WINS at the CartItem row level — a deliberate,
//    accepted simplification: two tabs editing the same line each issue one atomic UPDATE, and
//    whichever reaches the database last wins, with no conflict detection or merge. Cart editing
//    is low-stakes; the real atomicity guarantees (stock decrement, discount redemption) live at
//    checkout (Modules 6.4/6.5/6.6's injected-tx patterns, Module 7.6).
//  - Eventual-consistency window (accepted, documented): a product archived/deactivated in the gap
//    between addToCart's validation and its CartItem write is not caught by addToCart — it is
//    caught on the NEXT cart view by removeStaleCartItems (same last-write-wins tradeoff Module 6.4
//    accepts for its restock path). The cart's stock cap is likewise advisory: the authoritative
//    stock check/decrement is checkout's (Module 6.4's decrementStock).
// ============================================================================================

export type CartOwner = { customerId: string; anonymousId?: undefined } | { anonymousId: string; customerId?: undefined };

export type CartLine = {
  cartItemId: string;
  productId: string;
  name: string;
  price: number;
  priceLabel: string;
  currency: string;
  image: string;
  category: string;
  quantity: number;
  /** Current Product.stock — the quantity stepper's ceiling ("Max available: {stock}"). */
  stock: number;
  role: CartRole;
  strength: CartStrength;
  coverage: string[];
};

export type CartWithItems = {
  id: string;
  tenantId: string;
  customerId: string | null;
  anonymousId: string | null;
  updatedAt: Date;
  items: CartLine[];
  subtotal: number;
  subtotalLabel: string;
  currency: string;
};

/** Upper bound on any single line's quantity, independent of stock (garbage-input guard). */
export const MAX_LINE_QUANTITY = 999;
const MAX_ID_LENGTH = 64;

export class CartOwnerError extends Error {}

function assertOwner(owner: CartOwner): { customerId: string } | { anonymousId: string } {
  const c = owner?.customerId;
  const a = owner?.anonymousId;
  const valid = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= MAX_ID_LENGTH;
  if (valid(c) && a === undefined) return { customerId: c! };
  if (valid(a) && c === undefined) return { anonymousId: a! };
  throw new CartOwnerError("A cart owner must be exactly one of customerId / anonymousId.");
}

function ownerWhere(tenantId: string, owner: CartOwner): Prisma.CartWhereUniqueInput {
  const o = assertOwner(owner);
  return "customerId" in o
    ? { tenantId_customerId: { tenantId, customerId: o.customerId } }
    : { tenantId_anonymousId: { tenantId, anonymousId: o.anonymousId } };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Re-runs a whole tenant-context transaction on a unique-index violation (P2002 aborts the
 * transaction it happens in, so the retry must be a fresh one). Only reachable if Prisma ever
 * downgrades an upsert to its non-native form; the native ON CONFLICT path never raises it.
 */
async function withCartRetry<T>(tenantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withTenantContext(tenantId, fn);
    } catch (err) {
      if (attempt < 3 && isUniqueViolation(err)) continue;
      throw err;
    }
  }
}

/** Atomic find-or-create of the owner's Cart row inside an existing tenant-context tx. */
async function upsertCartId(tx: Prisma.TransactionClient, tenantId: string, owner: CartOwner): Promise<string> {
  const o = assertOwner(owner);
  const cart = await tx.cart.upsert({
    where: ownerWhere(tenantId, owner),
    create: { tenantId, ...o },
    // A deliberate NO-OP update (tenantId set to its own, unchanged value). It must be NON-EMPTY:
    // with `update: {}` Prisma silently falls back to SELECT-then-INSERT — exactly the race this
    // function exists to close (confirmed from the real query log during 7.4's build). With a
    // non-empty update Prisma emits a native
    //   INSERT ... ON CONFLICT ("tenantId","anonymousId"|"customerId") DO UPDATE ... RETURNING id
    // Cart.updatedAt is not @updatedAt, so this no-op does not count as cart activity.
    update: { tenantId },
    select: { id: true },
  });
  return cart.id;
}

async function touchCart(tx: Prisma.TransactionClient, cartId: string): Promise<void> {
  await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() }, select: { id: true } });
}

async function readCart(tx: Prisma.TransactionClient, cartId: string): Promise<CartWithItems> {
  const cart = await tx.cart.findUniqueOrThrow({
    where: { id: cartId },
    select: {
      id: true,
      tenantId: true,
      customerId: true,
      anonymousId: true,
      updatedAt: true,
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          quantity: true,
          product: {
            select: {
              id: true,
              name: true,
              price: true,
              currency: true,
              images: true,
              stock: true,
              roleTag: true,
              category: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  const items: CartLine[] = cart.items.map((it) => {
    const p = it.product;
    const price = Number(p.price);
    return {
      cartItemId: it.id,
      productId: p.id,
      name: p.name,
      price,
      priceLabel: formatPrice(p.price.toString(), p.currency),
      currency: p.currency,
      image: safeImageUrl(p.images[0]) ?? "",
      category: p.category.name,
      quantity: it.quantity,
      stock: p.stock,
      ...deriveSmartTags(p.category.name, p.roleTag),
    };
  });
  const currency = items[0]?.currency ?? "USD";
  // Sum in integer minor units so 0.1 + 0.2-style float drift never reaches the displayed total.
  const subtotalMinor = items.reduce((sum, i) => sum + Math.round(i.price * 100) * i.quantity, 0);
  const subtotal = subtotalMinor / 100;
  return {
    id: cart.id,
    tenantId: cart.tenantId,
    customerId: cart.customerId,
    anonymousId: cart.anonymousId,
    updatedAt: cart.updatedAt,
    items,
    subtotal,
    subtotalLabel: formatPrice(subtotal.toFixed(2), currency),
    currency,
  };
}

/**
 * Find-or-create the owner's cart (atomic upsert — see CONCURRENCY CONTRACT) and return it with
 * its line items. Lines are returned as stored; the cart page calls removeStaleCartItems right
 * after, so stale lines never reach the UI.
 */
export async function getCart(tenantId: string, owner: CartOwner): Promise<CartWithItems> {
  return withCartRetry(tenantId, async (tx) => readCart(tx, await upsertCartId(tx, tenantId, owner)));
}

export type AddToCartOutcome =
  | { ok: true; item: CartProductSnapshot; quantity: number; maxAvailable: number; capped: boolean }
  | { ok: false; error: "not_available" | "out_of_stock" | "max_quantity_reached" | "invalid_quantity"; message: string };

export function maxAvailableMessage(n: number): string {
  return `Max available: ${n}`;
}

/**
 * Adds `quantity` of a product to the owner's cart. Re-validates the product server-side AT THE
 * MOMENT OF THE CALL (this tenant's, isActive, not archived, restricted_use label on file, in
 * stock) — nothing the client rendered is trusted — and caps the resulting line quantity at the
 * product's current stock. A line already at the stock ceiling is refused with "Max available: N".
 */
export async function addToCart(
  tenantId: string,
  owner: CartOwner,
  productId: unknown,
  quantity: unknown = 1
): Promise<AddToCartOutcome> {
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    return { ok: false, error: "invalid_quantity", message: "Choose a quantity between 1 and 999." };
  }
  return withCartRetry(tenantId, async (tx): Promise<AddToCartOutcome> => {
    const v = await validateProductForCartTx(tx, tenantId, productId);
    if (!v.ok) return v;
    const ceiling = Math.min(v.stock, MAX_LINE_QUANTITY);
    const cartId = await upsertCartId(tx, tenantId, owner);
    // ONE atomic statement: insert the line, or add to it, never above the stock ceiling. The
    // `WHERE quantity < ceiling` makes a click on an already-maxed line a no-op (0 rows returned).
    const rows = await tx.$queryRaw<{ quantity: number }[]>`
      INSERT INTO "CartItem" ("id", "cartId", "productId", "quantity")
      VALUES (${randomUUID()}, ${cartId}, ${v.item.id}, LEAST(${quantity}::int, ${ceiling}::int))
      ON CONFLICT ("cartId", "productId") DO UPDATE
        SET "quantity" = LEAST("CartItem"."quantity" + ${quantity}::int, ${ceiling}::int)
        WHERE "CartItem"."quantity" < ${ceiling}::int
      RETURNING "quantity"`;
    if (rows.length === 0) {
      return {
        ok: false,
        error: "max_quantity_reached",
        message: `You already have the maximum available of ${v.item.name} in your cart (${maxAvailableMessage(v.stock)}).`,
      };
    }
    await touchCart(tx, cartId);
    const newQty = Number(rows[0].quantity);
    return { ok: true, item: v.item, quantity: newQty, maxAvailable: v.stock, capped: newQty >= ceiling };
  });
}

export type UpdateQuantityOutcome =
  | { ok: true; quantity: number; maxAvailable: number; capped: boolean }
  | { ok: false; error: "not_found" | "not_available" | "out_of_stock" | "invalid_quantity"; message: string };

/**
 * Sets a line's quantity (LAST-WRITE-WINS, see CONCURRENCY CONTRACT), capped at current stock. A
 * request above stock is not refused outright — it is clamped to the ceiling and reported as
 * `capped` so the UI can show "Max available: N". To remove a line use removeCartItem (quantity
 * must be >= 1). A stale (archived/deactivated) product is NOT silently deleted here: the action
 * returns not_available and the next cart render's removeStaleCartItems removes it WITH the
 * consolidated notice, so the farmer always learns why it vanished.
 */
export async function updateCartItemQuantity(
  tenantId: string,
  owner: CartOwner,
  productId: unknown,
  quantity: unknown
): Promise<UpdateQuantityOutcome> {
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    return { ok: false, error: "invalid_quantity", message: "Choose a quantity between 1 and 999." };
  }
  if (typeof productId !== "string" || productId.length === 0 || productId.length > MAX_ID_LENGTH) {
    return { ok: false, error: "not_found", message: "That item is no longer in your cart." };
  }
  return withTenantContext(tenantId, async (tx): Promise<UpdateQuantityOutcome> => {
    const cart = await tx.cart.findUnique({ where: ownerWhere(tenantId, owner), select: { id: true } });
    if (!cart) return { ok: false, error: "not_found", message: "That item is no longer in your cart." };
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId },
      select: { name: true, stock: true, isActive: true, archivedAt: true },
    });
    if (!product || !product.isActive || product.archivedAt) {
      return { ok: false, error: "not_available", message: "This product is no longer available." };
    }
    if (product.stock <= 0) {
      return { ok: false, error: "out_of_stock", message: `${product.name} is out of stock.` };
    }
    const ceiling = Math.min(product.stock, MAX_LINE_QUANTITY);
    const next = Math.min(quantity, ceiling);
    const { count } = await tx.cartItem.updateMany({ where: { cartId: cart.id, productId }, data: { quantity: next } });
    if (count === 0) return { ok: false, error: "not_found", message: "That item is no longer in your cart." };
    await touchCart(tx, cart.id);
    return { ok: true, quantity: next, maxAvailable: product.stock, capped: next < quantity };
  });
}

/** Removes a line from the owner's cart. Idempotent: removing an absent line returns removed: false. */
export async function removeCartItem(tenantId: string, owner: CartOwner, productId: unknown): Promise<{ removed: boolean }> {
  if (typeof productId !== "string" || productId.length === 0 || productId.length > MAX_ID_LENGTH) return { removed: false };
  return withTenantContext(tenantId, async (tx) => {
    const cart = await tx.cart.findUnique({ where: ownerWhere(tenantId, owner), select: { id: true } });
    if (!cart) return { removed: false };
    const { count } = await tx.cartItem.deleteMany({ where: { cartId: cart.id, productId } });
    if (count > 0) await touchCart(tx, cart.id);
    return { removed: count > 0 };
  });
}

/**
 * Called on EVERY cart view. Deletes every line whose product is now deactivated
 * (isActive = false) or archived (archivedAt IS NOT NULL), and returns their names for the cart
 * page's ONE consolidated removal Alert.
 *
 * A single DELETE ... RETURNING statement: idempotent (an already-clean cart returns [] every
 * time, never an error) and race-safe (two concurrent cart views can never both "remove" — and so
 * both announce — the same line; Postgres hands each deleted row to exactly one statement).
 *
 * tenantId is required alongside cartId (vs. the guide's `removeStaleCartItems(cartId)`) because
 * every Cart/CartItem query must run inside withTenantContext — without it RLS returns zero rows.
 */
export async function removeStaleCartItems(tenantId: string, cartId: string): Promise<{ removedProductNames: string[] }> {
  if (typeof cartId !== "string" || cartId.length === 0 || cartId.length > MAX_ID_LENGTH) return { removedProductNames: [] };
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ name: string }[]>`
      DELETE FROM "CartItem" ci
      USING "Product" p
      WHERE ci."productId" = p."id"
        AND ci."cartId" = ${cartId}
        AND (p."isActive" = false OR p."archivedAt" IS NOT NULL)
      RETURNING p."name"::text AS "name"`
  );
  return { removedProductNames: rows.map((r) => r.name).sort((a, b) => a.localeCompare(b)) };
}

/**
 * SRS 4.1 "Cart merge on login": folds the guest's anonymous cart into the now-authenticated
 * customer's persisted cart — quantities for a product present in BOTH are SUMMED (capped at the
 * product's current stock), products only in the guest cart are added as new lines, stale or
 * out-of-stock guest lines are dropped (they would be removed on the next view anyway) — then
 * deletes the guest Cart row. All in ONE transaction, with the guest cart row locked
 * (SELECT ... FOR UPDATE) first, so two concurrent logins for the same guest can never merge it
 * twice (the second waits, then finds the row gone and merges nothing).
 *
 * Returns { merged: true } only if at least one guest line actually changed the customer's cart —
 * the UI shows "Your cart items have been saved to your account" only in that case.
 *
 * !!! CALLER CONTRACT (Module 7.5): this MUST be `await`ed, and awaited BEFORE the post-login /
 * post-signup redirect is issued — NEVER fire-and-forget it (`void mergeCartOnLogin(...)`, a
 * non-awaited promise, `after()`, a queue). The entire point of the function is that the merged
 * cart exists by the time the redirect target renders ("a guest who adds items, proceeds to
 * checkout, and is redirected to log in does not lose their cart contents" — SRS 4.1). It has no
 * redirect/response behaviour of its own; 7.5 decides where in its flow to call it. `customerId`
 * must be the customer just authenticated FOR THIS TENANT (the caller guarantees the match).
 */
export async function mergeCartOnLogin(tenantId: string, anonymousId: string, customerId: string): Promise<{ merged: boolean }> {
  assertOwner({ anonymousId });
  assertOwner({ customerId });
  return withCartRetry(tenantId, async (tx) => {
    const guest = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Cart" WHERE "tenantId" = ${tenantId} AND "anonymousId" = ${anonymousId} FOR UPDATE`;
    if (guest.length === 0) return { merged: false };
    const guestCartId = guest[0].id;

    const lines = await tx.cartItem.findMany({
      where: { cartId: guestCartId, product: { ...VISIBLE_PRODUCT, stock: { gt: 0 } } },
      select: { productId: true, quantity: true, product: { select: { stock: true } } },
    });

    let changed = 0;
    if (lines.length > 0) {
      const customerCartId = await upsertCartId(tx, tenantId, { customerId });
      for (const line of lines) {
        const ceiling = Math.min(line.product.stock, MAX_LINE_QUANTITY);
        const rows = await tx.$queryRaw<{ quantity: number }[]>`
          INSERT INTO "CartItem" ("id", "cartId", "productId", "quantity")
          VALUES (${randomUUID()}, ${customerCartId}, ${line.productId}, LEAST(${line.quantity}::int, ${ceiling}::int))
          ON CONFLICT ("cartId", "productId") DO UPDATE
            SET "quantity" = LEAST("CartItem"."quantity" + ${line.quantity}::int, ${ceiling}::int)
            WHERE "CartItem"."quantity" < ${ceiling}::int
          RETURNING "quantity"`;
        changed += rows.length;
      }
      if (changed > 0) await touchCart(tx, customerCartId);
    }

    await tx.cart.delete({ where: { id: guestCartId }, select: { id: true } }); // cascades its CartItems
    return { merged: changed > 0 };
  });
}

/**
 * "Farmers also add" — up to `limit` of this tenant's visible, in-stock products not already in
 * the cart (catalog/cuid order — the same "first N of the catalog" rule the original strip's
 * `PRODUCTS.filter(...).slice(0, 2)` used, now against the tenant's REAL catalog).
 */
export async function getCartRecommendations(
  tenantId: string,
  excludeProductIds: string[],
  limit = 2
): Promise<{ id: string; name: string; image: string; priceLabel: string }[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.product.findMany({
      where: {
        tenantId,
        ...VISIBLE_PRODUCT,
        stock: { gt: 0 },
        id: { notIn: excludeProductIds },
        // restricted_use products need their label on file to be sellable (validateProductForCart
        // would refuse them) — never recommend something Add would reject.
        OR: [{ regulatoryClass: "general_use" }, { approvedLabelUrl: { not: null } }],
      },
      orderBy: { id: "asc" },
      take: limit,
      select: { id: true, name: true, images: true, price: true, currency: true },
    })
  );
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    image: safeImageUrl(p.images[0]) ?? "",
    priceLabel: formatPrice(p.price.toString(), p.currency),
  }));
}
