import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { likeLiteral, pageMeta, parseListParams } from "@/lib/dashboard-list-params";
import { velocityBurstIds } from "@/lib/reviews/velocity";
import { REVIEW_SORTS, REVIEW_STATUSES } from "@/lib/reviews/list";
import { withErrorHandling } from "@/lib/with-error-handling";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// GET /api/dashboard/reviews - the cross-product reviews index (read only). Same roles as the product Reviews tab; moderation
// (hide / restore / delete / respond) stays on /api/dashboard/products/[id]/reviews/[reviewId]. ?page=&pageSize<=100&q=
// &sort=createdAt|rating&dir=&status=visible|hidden|flagged|responded|unanswered&rating=1..5. Unknown values are ignored.
async function GETImpl(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute([...ALLOWED_ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/products");
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;
  const sp = req.nextUrl.searchParams;
  const lp = parseListParams(sp, { defaultSort: "createdAt", defaultDir: "desc", sorts: REVIEW_SORTS, statuses: REVIEW_STATUSES });
  const ratingRaw = Number.parseInt(sp.get("rating") ?? "", 10);
  const rating = ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null;
  const q = lp.q ? likeLiteral(lp.q) : "";
  const where = {
    tenantId,
    ...(lp.status === "visible" ? { hiddenAt: null } : {}),
    ...(lp.status === "hidden" ? { hiddenAt: { not: null } } : {}),
    ...(lp.status === "flagged" ? { isFlagged: true } : {}),
    ...(lp.status === "responded" ? { tenantResponse: { not: null } } : {}),
    ...(lp.status === "unanswered" ? { tenantResponse: null } : {}),
    ...(rating ? { rating } : {}),
    ...(q
      ? {
          OR: [
            { body: { contains: q, mode: "insensitive" as const } },
            { product: { name: { contains: q, mode: "insensitive" as const } } },
            { customer: { name: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const dir = lp.dir;
  const orderBy = lp.sort === "rating" ? [{ rating: dir }, { createdAt: "desc" as const }, { id: "desc" as const }] : [{ createdAt: dir }, { id: dir }];
  const out = await withTenantContext(tenantId, async (tx) => {
    const total = await tx.productReview.count({ where });
    const meta = pageMeta(total, lp.page, lp.pageSize);
    const rows = await tx.productReview.findMany({
      where,
      orderBy,
      skip: (meta.page - 1) * meta.pageSize,
      take: meta.pageSize,
      select: {
        id: true, rating: true, body: true, tenantResponse: true, hiddenAt: true, isFlagged: true, createdAt: true, productId: true,
        product: { select: { name: true } },
        customer: { select: { name: true } },
        order: { select: { status: true } },
      },
    });
    const [all, hidden, flagged] = await Promise.all([
      tx.productReview.count({ where: { tenantId } }),
      tx.productReview.count({ where: { tenantId, hiddenAt: { not: null } } }),
      tx.productReview.count({ where: { tenantId, isFlagged: true } }),
    ]);
    return { rows, meta, counts: { all, hidden, flagged } };
  });
  const byProduct = new Map<string, { id: string; createdAt: Date }[]>();
  for (const r of out.rows) byProduct.set(r.productId, [...(byProduct.get(r.productId) ?? []), { id: r.id, createdAt: r.createdAt }]);
  const burst = new Set<string>();
  for (const rows of byProduct.values()) for (const id of velocityBurstIds(rows)) burst.add(id);
  const reviews = out.rows.map((r) => ({
    id: r.id,
    productId: r.productId,
    productName: r.product.name,
    customerName: r.customer.name,
    rating: r.rating,
    body: r.body,
    tenantResponse: r.tenantResponse,
    hidden: r.hiddenAt !== null,
    createdAt: r.createdAt.toISOString(),
    flagged: r.isFlagged || r.order.status === "disputed" || r.order.status === "refunded" || burst.has(r.id),
  }));
  return NextResponse.json({ reviews, counts: out.counts, ...out.meta }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
