import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { parseReturnInput } from "@/lib/store-policies/shared";
import { createReturnRequest } from "@/lib/returns/server";

// POST /api/storefront/profile/orders/[id]/return - SF2: the customer asks to return an order. Ownership, status, window and the
// one-open-request rule are all enforced in createReturnRequest; a foreign or unknown order id is a plain 404.
const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function handler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  if (!ID.test(id)) return apiError(404, "not_found", "Order not found.");

  const rl = await limit({ prefix: "ratelimit:return-request", key: `${tenantId}:${customer.id}`, limit: 5, windowSec: 3600, onError: "memory", logTag: "return-request" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "You have sent several return requests recently. Please wait before sending another.") as NextResponse;

  const parsed = parseReturnInput(await req.json().catch(() => null));
  if (!parsed.ok) {
    return NextResponse.json({ error: "validation_error", message: parsed.message, retryable: false, fieldErrors: { [parsed.field]: [parsed.message] } }, { status: 400 });
  }
  const r = await createReturnRequest(tenantId, { id: customer.id, name: customer.name, email: customer.email }, id, { reason: parsed.reason, note: parsed.note });
  if (r.ok) return NextResponse.json({ ok: true, id: r.id }, { status: 201, headers: { "Cache-Control": "no-store" } });
  if (r.error === "not_found") return apiError(404, "not_found", "Order not found.");
  if (r.error === "open_exists") return apiError(409, "open_exists", "You already have an open return request for this order.");
  const why = r.reason === "rejected_limit" ? "This order has had several return requests declined. Please contact the store." : r.reason === "window" ? "The return window for this order has passed. Please contact the store." : r.reason === "status" ? "Return requests open once an order has shipped." : "This store is not taking return requests online. Please contact the store.";
  return apiError(409, "not_eligible", why);
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
