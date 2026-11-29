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
import { issueRefund, STAFF_REFUNDABLE_STATUSES } from "@/lib/payments/issue-refund";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { logErr } from "@/lib/payments/log-err";
import { currencyExponent } from "@/lib/checkout/take-rate";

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
      "dashboard-refund", // F-430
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
    return NextResponse.json(
      { ...buildPlanUpgradeErrorResponse("standard"), message: "This feature requires the Standard plan or higher.", retryable: false },
      { status: 403 },
    );
  }

  // Module 14.1 (SRS 5.6 row 9): per-staff-account refund throttle, after auth/role/plan, before any body/DB work.
  const rl = await checkRefundRateLimit(tenantId, user.id);
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;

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

  // Optional client request token (generated once per dialog open): a retry of the same request
  // replays the first refund instead of creating a second one.
  // REQUIRED: without it a retry after a lost response would mint a fresh key (the fallback key embeds
  // Stripe's moving amount_refunded) and refund twice.
  const token = typeof body?.requestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.requestId) ? body.requestId : undefined;
  if (!token) return apiError(400, "validation_error", "Missing request token. Reload the page and try again.");

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId }, select: { status: true, total: true, refundedAmount: true, currency: true, stripePaymentIntentId: true, disputeOutcome: true } })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");
  if (order.status === "disputed" && order.disputeOutcome === "lost") {
    return apiError(409, "dispute_lost", "The dispute on this order was lost, so Stripe has already taken this payment back. It can't be refunded again.");
  }
  if (!(STAFF_REFUNDABLE_STATUSES as readonly string[]).includes(order.status)) {
    return apiError(409, "not_refundable", `A ${order.status.replace(/_/g, " ")} order can't be refunded from here.`);
  }
  if (!order.stripePaymentIntentId) {
    return apiError(409, "no_payment_intent", "This order has no Stripe payment to refund (it was paid off-platform).");
  }
  // A-009: money has at most 2 decimals (0 for JPY-style currencies). A sub-cent amount used to be rounded by float arithmetic to a
  // different cent than the one typed (33.335 -> 33.33 or 33.34 depending on representation); refuse it like every other money input.
  if (amount !== "full") {
    let exp = 2;
    try {
      exp = currencyExponent(order.currency);
    } catch {
      exp = 2;
    }
    const scaled = amount * 10 ** exp;
    if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
      return apiError(400, "validation_error", exp === 0 ? "Enter a whole-number refund amount." : "A refund amount can have at most 2 decimal places.");
    }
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

  // Stripe replays a cached failure for the same idempotency key for 24h: every retry after a failed
  // attempt moves to a new key generation (= number of failed attempts already audited).
  const keyVersion = await withTenantContext(tenantId, (tx) =>
    tx.auditLog.count({
      where: {
        tenantId,
        targetType: "Order",
        targetId: id,
        action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED,
        metadata: { path: ["outcome"], equals: "failed" },
      },
    })
  ).catch(() => 0);

  const result = await issueRefund({
    idempotencyToken: token,
    keyVersion,
    tenantId,
    orderId: id,
    amount,
    initiatedBy: "staff",
    actorUserId: user.id,
    actorName: actorNameSnapshotOf(user),
  });
  // Audit: staff initiated a refund (success = request accepted by Stripe, webhook confirms later;
  // failure = Stripe/validation rejected it). Best-effort: never blocks the response.
  try {
    await withTenantContext(tenantId, (tx) =>
      tx.auditLog.create({
        data: {
          actorUserId: user.id,
          actorNameSnapshot: actorNameSnapshotOf(user),
          tenantId,
          action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED,
          targetType: "Order",
          targetId: id,
          metadata: {
            mode,
            amount: result.success ? result.amount ?? null : amount === "full" ? "full" : amount,
            // "failed_unverified" (lost response, nothing created) is NOT counted by keyVersion above:
            // the retry must reuse the same idempotency key.
            outcome: result.success ? "requested" : result.retrySameKey ? "failed_unverified" : "failed",
            ...(result.success ? { refundId: result.refundId } : { error: result.error ?? "refund_failed", message: result.message ?? null }),
          },
        },
      })
    );
  } catch (err) {
    logErr(`[refund-route] order=${id}: audit write failed:`, err);
  }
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
