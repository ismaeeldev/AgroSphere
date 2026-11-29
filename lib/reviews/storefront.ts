import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";

// SRS 3.3.3a - storefront review submission. Verified purchasers only: the customer must own a
// `delivered` Order (of THIS tenant) that contains the product. One review per order+product
// (ProductReview @@unique([orderId, productId])). Rating/body are validated server-side.
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 2000;

export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(REVIEW_BODY_MIN, `Write at least ${REVIEW_BODY_MIN} characters.`).max(REVIEW_BODY_MAX, `Keep it under ${REVIEW_BODY_MAX} characters.`),
});

/**
 * F-2771: the single definition of a VERIFIED purchase for a review. Delivered, paid through Stripe (a cash / off-platform order that the
 * owner marked delivered does not count), not refunded, and no approved or refunded return on it.
 */
export function verifiedPurchaseWhere(tenantId: string, customerId: string, productId: string): Prisma.OrderWhereInput {
  return {
    tenantId,
    customerId,
    status: "delivered",
    stripePaymentIntentId: { not: null },
    refundedAmount: { equals: 0 },
    returnRequests: { none: { status: { in: ["approved", "refunded"] } } },
    items: { some: { productId } },
  };
}

export type SubmitReviewResult =
  | { kind: "created"; id: string; /** True when the store holds new reviews for approval: the review is saved but NOT public yet. */ held: boolean }
  | { kind: "not_found" }
  | { kind: "not_eligible" }
  | { kind: "already_reviewed" };

/** Average of visible reviews (hidden ones excluded), null when none. Stored on Product.rating (Decimal(3,2)). */
export async function recomputeProductRating(tx: Prisma.TransactionClient, tenantId: string, productId: string): Promise<void> {
  // Audit C-014: serialise concurrent recomputes on the product row; the later one then aggregates AFTER the earlier review change committed (READ COMMITTED), so the stored average can no longer be stale.
  await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${productId} AND "tenantId" = ${tenantId} FOR NO KEY UPDATE`;
  const agg = await tx.productReview.aggregate({ where: { tenantId, productId, hiddenAt: null }, _avg: { rating: true } });
  const avg = agg._avg.rating;
  await tx.product.updateMany({ where: { id: productId, tenantId }, data: { rating: avg === null ? null : Math.round(avg * 100) / 100 } });
}

export async function submitReview(args: { tenantId: string; customerId: string; productId: string; rating: number; body: string }): Promise<SubmitReviewResult> {
  const { tenantId, customerId, productId, rating, body } = args;
  return withTenantContext(tenantId, async (tx) => {
    const product = await tx.product.findFirst({ where: { id: productId, tenantId, isActive: true, archivedAt: null }, select: { id: true } });
    if (!product) return { kind: "not_found" } as const;
    // Delivered orders of this customer containing the product, oldest first, that have no review yet.
    const orders = await tx.order.findMany({
      where: verifiedPurchaseWhere(tenantId, customerId, productId),
      orderBy: { createdAt: "asc" },
      select: { id: true, reviews: { where: { productId }, select: { id: true } } },
      take: 200,
    });
    if (orders.length === 0) return { kind: "not_eligible" } as const;
    const target = orders.find((o) => o.reviews.length === 0);
    if (!target) return { kind: "already_reviewed" } as const;
    try {
      // F-237: a store that holds new reviews creates them hidden; staff Restore publishes (and the rating is recomputed then).
      const hold = (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { holdNewReviews: true } }))?.holdNewReviews === true;
      const created = await tx.productReview.create({ data: { tenantId, productId, customerId, orderId: target.id, rating, body, ...(hold ? { hiddenAt: new Date() } : {}) } });
      await recomputeProductRating(tx, tenantId, productId);
      return { kind: "created", id: created.id, held: hold } as const;
    } catch (err) {
      if ((err as { code?: string })?.code === "P2002") return { kind: "already_reviewed" } as const;
      throw err;
    }
  });
}

export interface PublicReview {
  id: string;
  rating: number;
  body: string;
  tenantResponse: string | null;
  createdAt: string;
  author: string;
}

/** First name + last initial only: no full customer name on a public page. */
export function publicAuthorName(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Verified customer";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export async function listPublicReviews(tenantId: string, productId: string, take = 50): Promise<{ reviews: PublicReview[]; count: number; average: number | null }> {
  return withTenantContext(tenantId, async (tx) => {
    const where = { tenantId, productId, hiddenAt: null };
    const [rows, agg] = await Promise.all([
      tx.productReview.findMany({ where, orderBy: { createdAt: "desc" }, take, select: { id: true, rating: true, body: true, tenantResponse: true, createdAt: true, customer: { select: { name: true } } } }),
      tx.productReview.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
    ]);
    return {
      reviews: rows.map((r) => ({ id: r.id, rating: r.rating, body: r.body, tenantResponse: r.tenantResponse, createdAt: r.createdAt.toISOString(), author: publicAuthorName(r.customer.name) })),
      count: agg._count._all,
      average: agg._avg.rating,
    };
  });
}

/** Whether this customer may review now (a delivered, not-yet-reviewed order with the product). */
export async function canReview(tenantId: string, customerId: string, productId: string): Promise<boolean> {
  return withTenantContext(tenantId, async (tx) => {
    const orders = await tx.order.findMany({
      where: verifiedPurchaseWhere(tenantId, customerId, productId),
      select: { reviews: { where: { productId }, select: { id: true } } },
      take: 200,
    });
    return orders.some((o) => o.reviews.length === 0);
  });
}
