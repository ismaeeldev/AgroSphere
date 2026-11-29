import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { deleteAddress, parseAddressInput, setDefaultAddress, updateAddress } from "@/lib/addresses/server";

// PUT (edit, or { setDefault: true } alone) / DELETE /api/storefront/profile/addresses/[id] - own rows only; a foreign or unknown id is 404.
const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function common(req: NextRequest, args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return { response: resolved.response } as const;
  const { tenantId, customer } = resolved.caller;
  const rl = await limit({ prefix: "ratelimit:address-write", key: `${tenantId}:${customer.id}`, limit: 30, windowSec: 600, onError: "memory", logTag: "address-write" });
  if (!rl.success) return { response: rateLimitedResponse(rl.retryAfterSeconds, "Too many changes. Please wait a moment and try again.") as NextResponse } as const;
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  if (!ID.test(id)) return { response: apiError(404, "not_found", "Address not found.") } as const;
  return { tenantId, customerId: customer.id, id } as const;
}

async function putHandler(req: NextRequest, ...args: unknown[]) {
  const c = await common(req, args);
  if ("response" in c) return c.response as NextResponse;
  const body = await req.json().catch(() => null);
  if (body && typeof body === "object" && (body as { setDefault?: unknown }).setDefault === true) {
    const r = await setDefaultAddress(c.tenantId, c.customerId, c.id);
    return r.ok ? NextResponse.json({ address: r.address }) : apiError(404, "not_found", "Address not found.");
  }
  const parsed = parseAddressInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: "validation_error", message: parsed.message, retryable: false, fieldErrors: Object.fromEntries(Object.entries(parsed.fieldErrors).map(([k, v]) => [k, [v]])) }, { status: 400 });
  }
  const r = await updateAddress(c.tenantId, c.customerId, c.id, parsed.data);
  return r.ok ? NextResponse.json({ address: r.address }) : apiError(404, "not_found", "Address not found.");
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const c = await common(req, args);
  if ("response" in c) return c.response as NextResponse;
  const r = await deleteAddress(c.tenantId, c.customerId, c.id);
  return r.ok ? NextResponse.json({ ok: true }) : apiError(404, "not_found", "Address not found.");
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));
