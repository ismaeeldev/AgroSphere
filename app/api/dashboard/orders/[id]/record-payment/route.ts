import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { recordOffPlatformPayment } from "@/lib/orders/off-platform-payment";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/dashboard/orders/[id]/record-payment { amount, note } - F-1334. Order staff record another payment received outside the platform
// against an off-platform order with a balance due. Row-locked, capped at the balance, noted and audited.
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/record-payment");
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!ORDER_ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");
  const body = await req.json().catch(() => null);
  const amount = typeof body?.amount === "number" ? body.amount : Number.NaN;
  const note = typeof body?.note === "string" ? body.note : "";
  const r = await recordOffPlatformPayment(guard.tenantId, id, amount, note, { id: guard.actor.id, nameSnapshot: guard.actor.nameSnapshot });
  if (!r.ok) return apiError(r.code === "not_found" ? 404 : r.code === "invalid_amount" || r.code === "too_much" ? 400 : 409, r.code === "invalid_amount" || r.code === "too_much" ? "validation_error" : r.code, r.message);
  return NextResponse.json({ success: true, received: r.received, balance: r.balance });
}
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
