import { NextRequest, NextResponse } from "next/server";
import { OrderStatus } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { ORDER_STATUS_LABELS } from "@/lib/orders/transitions";
import { ORDER_FULFILLMENT_TRANSITION_PATH } from "@/lib/guards/reject-if-tenant-suspended";

// The two transitions SRS 2.2.3 lets a SUSPENDED tenant still perform on an order already in
// flight. A request targeting one of these declares the registered fulfillment path to the guard
// (lib/guards/reject-if-tenant-suspended.ts's ORDER_FULFILLMENT_ROUTES); every other target
// declares the ordinary path, which a suspended tenant is rejected on. The FROM side of each
// (processing -> shipped, shipped -> delivered) is enforced by the transition table itself.
const FULFILLMENT_TARGETS: ReadonlySet<OrderStatus> = new Set<OrderStatus>(["shipped", "delivered"]);

// POST { toStatus } — the staff status-action buttons. Goes through transitionOrderStatus with
// initiator "staff", so ONLY SRS 3.5.1a's staff-initiated column is accepted — a stale UI or a
// hand-crafted request for any other jump (pending -> delivered, -> payment_confirmed, the
// oversold-resolution targets, ...) is rejected here at the API layer.
async function handler(req: NextRequest, ...args: unknown[]) {
  const body = await req.json().catch(() => null);
  const toStatus = body?.toStatus;
  const isKnownStatus = typeof toStatus === "string" && (Object.values(OrderStatus) as string[]).includes(toStatus);

  const path =
    isKnownStatus && FULFILLMENT_TARGETS.has(toStatus as OrderStatus)
      ? ORDER_FULFILLMENT_TRANSITION_PATH
      : "/dashboard/orders/transition";
  const guard = await guardOrdersRoute(req, path);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  if (!isKnownStatus) return apiError(400, "validation_error", "A valid target status is required.");

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const result = await transitionOrderStatus(id, toStatus as OrderStatus, {
    initiator: "staff",
    actorUserId: actor.id,
    actorNameSnapshot: actor.nameSnapshot,
    cancelledBy: "staff",
    tenantId,
  });

  if (!result.success) {
    if (result.error === "not_found") return apiError(404, "not_found", "Order not found.");
    return NextResponse.json(
      {
        error: "invalid_transition",
        // Staff-facing copy uses the same labels as the badges (not raw enum values); the most
        // common cause is a stale page after another staff member moved the order.
        message: result.status
          ? `This order is already ${ORDER_STATUS_LABELS[result.status]}, so it can't be marked ${ORDER_STATUS_LABELS[toStatus as OrderStatus]} — someone else probably updated it in the meantime.`
          : "That status change isn't allowed for this order.",
        currentStatus: result.status,
        retryable: false,
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ status: result.status, changed: result.changed });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
