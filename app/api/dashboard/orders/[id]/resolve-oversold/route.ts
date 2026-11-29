import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { orderNoteBodySchema } from "@/lib/orders/notes";
import {
  cancelOversoldOrderWithoutRefund,
  refundAndCancelOversoldOrder,
  transitionOrderStatus,
} from "@/lib/orders/state-machine";
import { withErrorHandling } from "@/lib/with-error-handling";
import type { Role } from "@prisma/client";
import { buildPlanUpgradeErrorResponse, requirePlan } from "@/lib/guards/require-plan";
import { checkRefundRateLimit } from "@/lib/payments/refund-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";

const REFUND_ROLES: Role[] = ["tenant_owner", "tenant_admin", "finance_manager"];

// POST { action: "refund_and_cancel" | "mark_resolved" | "cancel_no_refund", reason? } — the
// payment_confirmed_oversold resolution callout's actions (6.5 UI Reference). Deliberately a
// SEPARATE route from the generic status-action route: every action uses initiator
// "oversold_resolution", whose only legal source status is payment_confirmed_oversold — from any
// other status they are rejected by the gate itself (Testing item 8), not merely hidden.
//   - refund_and_cancel: Stripe-paid orders only (rejected 409 "no_payment_intent" otherwise).
//   - cancel_no_refund:  orders with NO Stripe PaymentIntent only (rejected 409
//                        "has_stripe_payment" otherwise); `reason` is REQUIRED (same validation
//                        as an internal note) and is logged as an OrderNote + AuditLog row.
type ResolveAction = "refund_and_cancel" | "mark_resolved" | "cancel_no_refund";
const ACTIONS: readonly ResolveAction[] = ["refund_and_cancel", "mark_resolved", "cancel_no_refund"];

async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/resolve-oversold", undefined, "dashboard-refund");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const action = body?.action as ResolveAction;
  if (!ACTIONS.includes(action)) {
    return apiError(400, "validation_error", "Unknown resolution action.");
  }

  if (action === "refund_and_cancel") {
    // Same gates as the staff refund route (POST /orders/[id]/refund): REFUND_ROLES (an
    // order_manager alone may not move money), the plan gate, and the per-staff refund throttle.
    if (!actor.roles.some((r) => REFUND_ROLES.includes(r))) {
      return apiError(403, "forbidden", "You don't have permission to issue refunds.");
    }
    const isOwnerOrAdmin = actor.roles.includes("tenant_owner") || actor.roles.includes("tenant_admin");
    if (!isOwnerOrAdmin && actor.roles.includes("finance_manager") && !(await requirePlan(tenantId, "standard"))) {
      return NextResponse.json(
        { ...buildPlanUpgradeErrorResponse("standard"), message: "This feature requires the Standard plan or higher.", retryable: false },
        { status: 403 }
      );
    }
    const rl = await checkRefundRateLimit(tenantId, actor.id);
    if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;
  }

  let result;
  if (action === "refund_and_cancel") {
    result = await refundAndCancelOversoldOrder(id, { tenantId, actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot });
  } else if (action === "cancel_no_refund") {
    const reason = orderNoteBodySchema.safeParse(body?.reason);
    if (!reason.success) {
      return apiError(400, "validation_error", "Add a short reason for closing this order without a refund.");
    }
    result = await cancelOversoldOrderWithoutRefund(id, {
      tenantId,
      actorUserId: actor.id,
      actorNameSnapshot: actor.nameSnapshot,
      reason: reason.data,
    });
  } else {
    // "Mark Resolved Manually": the tenant sourced the shortfall elsewhere and will still fulfil.
    // Moves to processing WITHOUT a refund. Stock is NOT decremented here (the confirmation-
    // time decrement was rolled back as a whole, and the tenant is fulfilling from stock
    // outside the system) — they adjust counts via Restock if needed. Because
    // stockDecrementedAt stays NULL, a later cancellation can't restore stock never taken.
    result = await transitionOrderStatus(id, "processing", {
      initiator: "oversold_resolution",
      actorUserId: actor.id,
      actorNameSnapshot: actor.nameSnapshot,
      tenantId,
    });
  }

  if (!result.success) {
    if (result.error === "not_found") return apiError(404, "not_found", "Order not found.");
    if (result.error === "refund_failed") {
      return NextResponse.json(
        { error: "refund_failed", message: result.message, currentStatus: result.status, retryable: true },
        { status: 502 }
      );
    }
    // Wrong resolution for this order's payment type — a stale page (or a hand-crafted request).
    // Not retryable as-is; the page re-syncs and shows the correct action.
    if (result.error === "no_payment_intent" || result.error === "has_stripe_payment") {
      return NextResponse.json(
        { error: result.error, message: result.message, currentStatus: result.status, retryable: false },
        { status: 409 }
      );
    }
    return NextResponse.json(
      {
        error: "invalid_transition",
        message: "This order is no longer oversold — refresh to see its current status.",
        currentStatus: result.status,
        retryable: false,
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ status: result.status });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
