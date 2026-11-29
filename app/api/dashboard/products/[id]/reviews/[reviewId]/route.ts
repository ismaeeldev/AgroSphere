import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { recomputeProductRating } from "@/lib/reviews/storefront";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { reviewPatchSchema } from "@/lib/reviews/hide-reason";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

const patchSchema = reviewPatchSchema;

// PATCH — hide/restore toggle on ProductReview.hiddenAt. "hide" also flags the review
// (isFlagged = true) per this sub-module's documented simple heuristic: staff choosing to hide a
// review is itself the judgment signal this project uses, there being no real velocity-detection
// system built yet (see schema.prisma's ProductReview.isFlagged doc comment). "restore" clears
// hiddenAt but deliberately leaves isFlagged as-is — restoring visibility doesn't retroactively
// un-flag a review that may still warrant a second look.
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
  const { params } = args[0] as { params: Promise<{ id: string; reviewId: string }> };
  const { id, reviewId } = await params;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "validation_error", message: parsed.error.issues[0]?.message ?? "A valid action is required.", retryable: false }, { status: 400 });
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.productReview.findFirst({ where: { id: reviewId, tenantId, productId: id }, select: { id: true } });
    if (!existing) return null;
    if (parsed.data.action === "hide") {
      const hidden = await tx.productReview.update({ where: { id: reviewId }, data: { hiddenAt: new Date(), isFlagged: true } });
      await recomputeProductRating(tx, tenantId, id);
      await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.REVIEW_MODERATED, targetType: "ProductReview", targetId: reviewId, metadata: { productId: id, action: "hide", reason: parsed.data.reason, note: parsed.data.note ?? null } } });
      return hidden;
    }
    const restored = await tx.productReview.update({ where: { id: reviewId }, data: { hiddenAt: null } });
    await recomputeProductRating(tx, tenantId, id);
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.REVIEW_MODERATED, targetType: "ProductReview", targetId: reviewId, metadata: { productId: id, action: "restore" } } });
    return restored;
  });

  if (!result) {
    return NextResponse.json({ error: "not_found", message: "Review not found.", retryable: false }, { status: 404 });
  }
  return NextResponse.json({ review: result });
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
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

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.productReview.findFirst({ where: { id: reviewId, tenantId, productId: id }, select: { id: true } });
    if (!existing) return { kind: "not_found" as const };
    await tx.productReview.delete({ where: { id: reviewId } });
    await recomputeProductRating(tx, tenantId, id);
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.REVIEW_DELETED, targetType: "ProductReview", targetId: reviewId, metadata: { productId: id } } });
    return { kind: "deleted" as const };
  });

  if (result.kind === "not_found") {
    return NextResponse.json({ error: "not_found", message: "Review not found.", retryable: false }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));
