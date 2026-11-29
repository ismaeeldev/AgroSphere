import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { checkReviewRateLimit } from "@/lib/reviews-rate-limit";
import { rateLimitedBody } from "@/lib/rate-limit/response";
import { reviewSchema, submitReview } from "@/lib/reviews/storefront";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/products/[id]/reviews - SRS 3.3.3a. Tenant from the subdomain (never the body), customer from
// the verified storefront session, verified-purchase + one-review-per-order enforced inside submitReview, 5/hour per
// customer per product (SRS 5.6 row 8).
async function handler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!ORDER_ID_PATTERN.test(id)) return apiError(404, "not_found", "Product not found.");

  const raw = await req.json().catch(() => null);
  const parsed = reviewSchema.safeParse(raw);
  if (!parsed.success) return apiError(400, "validation_error", parsed.error.issues[0]?.message ?? "Check your rating and review.");

  const rl = await checkReviewRateLimit(tenantId, customer.id, id);
  if (!rl.allowed) {
    const body = rateLimitedBody(rl.retryAfterSeconds ?? 3600, "You've submitted several reviews for this product. Try again later.");
    return NextResponse.json(body, { status: 429, headers: { "Retry-After": String(body.retryAfterSeconds) } });
  }

  const r = await submitReview({ tenantId, customerId: customer.id, productId: id, ...parsed.data });
  switch (r.kind) {
    case "created":
      return NextResponse.json({ success: true, id: r.id, held: r.held }, { status: 201, headers: { "Cache-Control": "no-store" } });
    case "not_found":
      return apiError(404, "not_found", "Product not found.");
    case "not_eligible":
      return apiError(403, "not_eligible", "Only customers with a delivered order for this product can review it.");
    case "already_reviewed":
      return apiError(409, "already_reviewed", "You've already reviewed this purchase.");
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
