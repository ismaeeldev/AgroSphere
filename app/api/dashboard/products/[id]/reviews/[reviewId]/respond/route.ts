import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

const schema = z.object({ response: z.string().trim().min(1, "Response cannot be empty.").max(2000) });

// POST — sets the tenant's public reply (ProductReview.tenantResponse), per SRS 3.3.3.
async function postHandler(req: NextRequest, ...args: unknown[]) {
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
  const { params } = args[0] as { params: Promise<{ id: string; reviewId: string }> };
  const { id, reviewId } = await params;

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", message: parsed.error.issues[0]?.message ?? "A response is required.", retryable: false },
      { status: 400 }
    );
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.productReview.findFirst({ where: { id: reviewId, tenantId, productId: id }, select: { id: true } });
    if (!existing) return null;
    const updated = await tx.productReview.update({ where: { id: reviewId }, data: { tenantResponse: parsed.data.response } });
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.REVIEW_RESPONDED, targetType: "ProductReview", targetId: reviewId, metadata: { productId: id } } });
    return updated;
  });

  if (!result) {
    return NextResponse.json({ error: "not_found", message: "Review not found.", retryable: false }, { status: 404 });
  }
  return NextResponse.json({ review: result });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));
