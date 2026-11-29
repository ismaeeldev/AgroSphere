import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { buildPlanUpgradeErrorResponse, requirePlan } from "@/lib/guards/require-plan";
import { apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { checkRefundRateLimit } from "@/lib/payments/refund-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { cancelAndRefundPaidOrder } from "@/lib/orders/cancel-and-refund";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { requestId } - F-415: cancel an ordinary paid order and refund it in full in one step (same roles/limits as the refund route).
const ROLES: Role[] = ["tenant_owner", "tenant_admin", "finance_manager"];
const ROUTE_PATH = "/dashboard/orders/cancel-and-refund";

async function handler(req: NextRequest, ...args: unknown[]) {
  let tenantId: string;
  let user: { id: string; name?: string | null; email?: string | null; roles: Role[] };
  try {
    const ctx = await guardDashboardRoute(ROLES, req.headers.get("x-tenant-id") ?? "", undefined, "dashboard-refund", req.method, ROUTE_PATH);
    tenantId = ctx.resolvedTenantId!;
    user = ctx.session!.user as typeof user;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const isOwnerOrAdmin = user.roles.includes("tenant_owner") || user.roles.includes("tenant_admin");
  if (!isOwnerOrAdmin && user.roles.includes("finance_manager") && !(await requirePlan(tenantId, "standard"))) {
    return NextResponse.json({ ...buildPlanUpgradeErrorResponse("standard"), message: "This feature requires the Standard plan or higher.", retryable: false }, { status: 403 });
  }
  const rl = await checkRefundRateLimit(tenantId, user.id);
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const token = typeof body?.requestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.requestId) ? body.requestId : undefined;
  if (!token) return apiError(400, "validation_error", "Missing request token. Reload the page and try again.");

  // Retry after a failed attempt uses a new Stripe idempotency generation (same rule as the refund route).
  const keyVersion = await withTenantContext(tenantId, (tx) =>
    tx.auditLog.count({ where: { tenantId, targetType: "Order", targetId: id, action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED, metadata: { path: ["outcome"], equals: "failed" } } })
  ).catch(() => 0);

  const result = await cancelAndRefundPaidOrder({ tenantId, orderId: id, token, actorUserId: user.id, actorName: actorNameSnapshotOf(user), keyVersion });
  if (!result.success) return apiError(result.status, result.error, result.message, result.status === 502);
  return NextResponse.json({ success: true, refundId: result.refundId, amount: result.amount, status: result.status });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
