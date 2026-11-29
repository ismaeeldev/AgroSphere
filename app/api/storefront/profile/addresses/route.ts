import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { createAddress, listAddresses, MAX_ADDRESSES, parseAddressInput } from "@/lib/addresses/server";

// GET / POST /api/storefront/profile/addresses - SF2 address book (requirement added by decision). Own rows only.
async function GETImpl(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  return NextResponse.json({ addresses: await listAddresses(tenantId, customer.id) }, { headers: { "Cache-Control": "no-store" } });
}

async function postHandler(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const rl = await limit({ prefix: "ratelimit:address-write", key: `${tenantId}:${customer.id}`, limit: 30, windowSec: 600, onError: "memory", logTag: "address-write" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many changes. Please wait a moment and try again.") as NextResponse;
  const parsed = parseAddressInput(await req.json().catch(() => null));
  if (!parsed.ok) {
    return NextResponse.json({ error: "validation_error", message: parsed.message, retryable: false, fieldErrors: Object.fromEntries(Object.entries(parsed.fieldErrors).map(([k, v]) => [k, [v]])) }, { status: 400 });
  }
  const r = await createAddress(tenantId, customer.id, parsed.data);
  if (!r.ok) return apiError(409, "limit_reached", `You can keep up to ${MAX_ADDRESSES} addresses. Remove one to add another.`);
  return NextResponse.json({ address: r.address }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));
