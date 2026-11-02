import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { buildPlanUpgradeErrorResponse, requirePlan } from "@/lib/guards/require-plan";
import { apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { issueRefund, STAFF_REFUNDABLE_STATUSES } from "@/lib/payments/issue-refund";

// POST { mode: "full" | "partial", amount?: number } — staff-initiated refund (SRS 6.11).
//
// GATING (PROJECT-STATE decision): the route guard is ROLE-ONLY (tenant_owner / tenant_admin /
// finance_manager), NO plan argument - owner/admin must never be blocked by plan tier. The only
// plan check is the narrow one below: a finance_manager (who is not also owner/admin) on a tenant
// below Standard is rejected 403.
//
// This route only INITIATES the Stripe refund. Order.status / Order.refundedAmount change when the
// charge.refunded webhook confirms (lib/stripe/handlers/refund.ts) - hence the 202.
const REFUND_ROLES: Role[] = ["tenant_owner", "tenant_admin", "finance_manager"];
const ROUTE_PATH = "/dashboard/orders/refund";

async function handler(req: NextRequest, ...args: unknown[]) {
  let tenantId: string;
  let user: { id: string; name?: string | null; email?: string | null; roles: Role[] };
  try {
    const ctx = await guardDashboardRoute(
      REFUND_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      ROUTE_PATH
    );
    tenantId = ctx.resolvedTenantId!;
    user = ctx.session!.user as typeof user;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const isOwnerOrAdmin = user.roles.includes("tenant_owner") || user.roles.includes("tenant_admin");
  if (!isOwnerOrAdmin && user.roles.includes("finance_manager") && !(await requirePlan(tenantId, "standard"))) {
    return NextResponse.json(buildPlanUpgradeErrorResponse("standard"), { status: 403 });
  }

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const mode = body?.mode;
  if (mode !== "full" && mode !== "partial") return apiError(400, "validation_error", "Choose a full or partial refund.");
  let amount: "full" | number = "full";
  if (mode === "partial") {
    if (typeof body?.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0) {
      return apiError(400, "validation_error", "Enter a refund amount greater than zero.");
    }
    amount = body.amount;
  }

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId }, select: { status: true, total: true, refundedAmount: true, currency: true } })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");
  if (!(STAFF_REFUNDABLE_STATUSES as readonly string[]).includes(order.status)) {
    return apiError(409, "not_refundable", `A ${order.status.replace(/_/g, " ")} order can't be refunded from here.`);
  }
  // Cheap pre-check against the webhook-confirmed total (the authoritative Stripe-side cap is
  // re-checked inside issueRefund before any refund call).
  const remaining = Math.round((Number(order.total) - Number(order.refundedAmount)) * 100) / 100;
  if (remaining <= 0) return apiError(409, "already_fully_refunded", "This order has already been fully refunded.");
  if (amount !== "full" && Math.round(amount * 100) / 100 > remaining) {
    return apiError(
      400,
      "exceeds_refundable",
      `You can refund at most ${remaining.toFixed(2)} ${order.currency} on this order (${Number(order.refundedAmount).toFixed(2)} already refunded).`
    );
  }

  const result = await issueRefund({
    tenantId,
    orderId: id,
    amount,
    initiatedBy: "staff",
    actorUserId: user.id,
    actorName: actorNameSnapshotOf(user),
  });
  if (!result.success) {
    const status =
      result.error === "not_found"
        ? 404
        : result.error === "already_fully_refunded" || result.error === "no_payment_intent" || result.error === "not_paid"
          ? 409
          : result.error === "exceeds_refundable" || result.error === "invalid_amount"
            ? 400
            : 502;
    return apiError(status, result.error ?? "refund_failed", result.message ?? "The refund could not be issued.", status === 502);
  }
  return NextResponse.json({ success: true, refundId: result.refundId, amount: result.amount, pending: true }, { status: 202 });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
