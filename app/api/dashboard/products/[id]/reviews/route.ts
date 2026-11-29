import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { velocityBurstIds } from "@/lib/reviews/velocity";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// GET — reviews list for the Reviews moderation tab on /dashboard/products/[id]/edit.
//
// "Flagged for review" is computed READ-SIDE here, honestly: ProductReview.isFlagged is only
// ever set true by staff judgment at hide-time (see [reviewId]/route.ts's PATCH handler) — there
// is no real rating-velocity/anomaly-detection background job in this project. The badge shown to
// staff is `review.isFlagged === true OR the review's linked Order.status is "disputed"/
// "refunded"`, computed here at read time with zero background job, per this sub-module's own
// documented decision (see schema.prisma's ProductReview.isFlagged doc comment).
async function GETImpl(req: NextRequest, ...args: unknown[]) {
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

  const reviews = await withTenantContext(tenantId, async (tx) => {
    const product = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!product) return null;
    return tx.productReview.findMany({
      where: { tenantId, productId: id },
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: {
        customer: { select: { id: true, name: true } },
        order: { select: { id: true, status: true } },
      },
    });
  });

  if (reviews === null) {
    return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
  }

  const burst = velocityBurstIds(reviews);
  const out = reviews.map((r) => ({
    id: r.id,
    rating: r.rating,
    body: r.body,
    tenantResponse: r.tenantResponse,
    createdAt: r.createdAt,
    hiddenAt: r.hiddenAt,
    customerName: r.customer.name,
    verifiedPurchase: true, // Order.id is a required, non-nullable FK on ProductReview — see schema's own comment
    flagged: r.isFlagged || r.order.status === "disputed" || r.order.status === "refunded" || burst.has(r.id),
  }));

  return NextResponse.json({ reviews: out });
}

export const GET = withErrorHandling(GETImpl);
