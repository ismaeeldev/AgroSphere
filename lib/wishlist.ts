import { randomUUID } from "node:crypto";
import { withTenantContext } from "@/lib/auth-db";
import { VISIBLE_PRODUCT } from "@/lib/storefront/home-catalog";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Module 12.5 (SRS 3.14.5) - server-persisted wishlist, every plan tier (no plan check anywhere here).
// Idempotent + race-safe: unique (customerId, productId) with INSERT .. ON CONFLICT DO NOTHING, and a
// per-customer advisory lock around the cap check so concurrent adds cannot overshoot the cap.

export const WISHLIST_CAP = 200;
export const WISHLIST_PAGE_SIZE = 24;
export const WISHLIST_CAP_MESSAGE = `Your wishlist is full (${WISHLIST_CAP} items). Remove something to save more.`;
const MAX_ID = 64;

export type WishlistResult =
  | { ok: true; wishlisted: boolean }
  | { ok: false; error: "not_available" | "cap_reached"; message: string };

function validId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= MAX_ID;
}

/**
 * Sets (desired boolean) or flips (desired omitted) the wishlist row. An explicit `desired` makes the
 * final persisted state equal the user's LAST intent even if two requests resolve out of order.
 */
export async function toggleWishlist(
  tenantId: string,
  customerId: string,
  productId: unknown,
  desired?: boolean
): Promise<WishlistResult> {
  if (!validId(productId)) return { ok: false, error: "not_available", message: "This product is no longer available." };
  return withTenantContext(tenantId, async (tx): Promise<WishlistResult> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"wishlist:" + customerId}))`;
    if (desired !== true) {
      const removed = await tx.wishlist.deleteMany({ where: { tenantId, customerId, productId } });
      if (removed.count > 0 || desired === false) return { ok: true, wishlisted: false };
    } else {
      const exists = await tx.wishlist.findUnique({ where: { customerId_productId: { customerId, productId } }, select: { id: true } });
      if (exists) return { ok: true, wishlisted: true };
    }
    const product = await tx.product.findFirst({ where: { id: productId, tenantId, ...VISIBLE_PRODUCT }, select: { id: true } });
    if (!product) return { ok: false, error: "not_available", message: "This product is no longer available." };
    // F-2174: rows for archived or deactivated products do not use up the cap (they are shown as unavailable and do not count).
    const count = await tx.wishlist.count({ where: { tenantId, customerId, product: { ...VISIBLE_PRODUCT } } });
    if (count >= WISHLIST_CAP) return { ok: false, error: "cap_reached", message: WISHLIST_CAP_MESSAGE };
    await tx.$executeRaw`
      INSERT INTO "Wishlist" ("id","tenantId","customerId","productId") VALUES (${randomUUID()}, ${tenantId}, ${customerId}, ${productId})
      ON CONFLICT ("customerId","productId") DO NOTHING`;
    return { ok: true, wishlisted: true };
  });
}

/** Which of `productIds` this customer has saved (one query). */
export async function getWishlistedIds(tenantId: string, customerId: string, productIds: readonly string[]): Promise<string[]> {
  const ids = [...new Set(productIds.filter(validId))].slice(0, 100);
  if (ids.length === 0) return [];
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.wishlist.findMany({ where: { tenantId, customerId, productId: { in: ids } }, select: { productId: true } })
  );
  return rows.map((r) => r.productId);
}

export type WishlistEntry = {
  id: string;
  productId: string;
  name: string;
  price: string;
  currency: string;
  image: string;
  categoryName: string;
  stock: number;
  /** false when the product has been archived/deactivated -> "No longer available". */
  available: boolean;
};
export type WishlistPage = { items: WishlistEntry[]; nextCursor: string | null; total: number };

/** Cursor pagination (newest first). `cursor` is a Wishlist row id; another customer's id yields an empty page. */
export async function listWishlist(
  tenantId: string,
  customerId: string,
  opts: { cursor?: string | null; limit?: number } = {}
): Promise<WishlistPage> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? WISHLIST_PAGE_SIZE) || WISHLIST_PAGE_SIZE, 1), 50);
  const cursor = validId(opts.cursor) ? opts.cursor : null;
  return withTenantContext(tenantId, async (tx) => {
    if (cursor) {
      const own = await tx.wishlist.findFirst({ where: { id: cursor, tenantId, customerId }, select: { id: true } });
      if (!own) return { items: [], nextCursor: null, total: 0 };
    }
    const [rows, total] = await Promise.all([
      tx.wishlist.findMany({
        where: { tenantId, customerId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          product: { select: { id: true, name: true, price: true, currency: true, images: true, stock: true, isActive: true, archivedAt: true, category: { select: { name: true } } } },
        },
      }),
      tx.wishlist.count({ where: { tenantId, customerId } }),
    ]);
    const page = rows.slice(0, limit);
    return {
      total,
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
      items: page.map((r) => ({
        id: r.id,
        productId: r.product.id,
        name: r.product.name,
        price: r.product.price.toString(),
        currency: r.product.currency,
        // F-2173: the same safe-URL and delivery-size helpers as the catalog (a 5 MB original is not sent to a 3G phone for a 96 px thumbnail).
        image: deliveryImageUrl(safeImageUrl(r.product.images[0]), 160) ?? "",
        categoryName: r.product.category.name,
        stock: r.product.stock,
        available: r.product.isActive && r.product.archivedAt === null,
      })),
    };
  });
}
