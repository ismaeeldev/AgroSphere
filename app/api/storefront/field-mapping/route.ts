import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { addFieldData, FieldLimitError, getFieldsForCustomer } from "@/lib/field-mapping/service";
import { MAX_FIELDS_PER_CUSTOMER, isSelfIntersecting, parseFieldName, parsePoints } from "@/lib/field-mapping/shared";

// Module 10.4 - GET lists the caller's saved fields, POST saves one. Auth required (SRS 4.11): no guest
// path, so a FieldData row can never exist without a customerId. Tenant from the subdomain, customer from
// the session; the body never supplies either. No requirePlan (every plan tier).
export async function GET(req: NextRequest): Promise<NextResponse> {
  const r = await resolveCheckoutCaller(req);
  if (!r.ok) return r.response;
  const fields = await getFieldsForCustomer(r.caller.tenantId, r.caller.customer.id);
  return NextResponse.json({ fields }, { headers: { "Cache-Control": "no-store" } });
}

async function post(req: NextRequest): Promise<NextResponse> {
  const r = await resolveCheckoutCaller(req);
  if (!r.ok) return r.response;
  let body: unknown;
  try { body = await req.json(); } catch { return apiError(400, "invalid_body", "Invalid request."); }
  const b = (body ?? {}) as Record<string, unknown>;
  const name = parseFieldName(b.name);
  if (!name) return apiError(400, "invalid_name", "Enter a field name (up to 60 characters).");
  const points = parsePoints(b.points);
  if (!points) return apiError(400, "invalid_boundary", "Draw a boundary with at least 3 points.");
  if (isSelfIntersecting(points)) return apiError(400, "invalid_boundary", "The boundary crosses itself. Undo and redraw it without crossing lines.");
  try {
    const field = await addFieldData(r.caller.tenantId, r.caller.customer.id, { name, points });
    return NextResponse.json({ field }, { status: 201 });
  } catch (e) {
    if (e instanceof FieldLimitError) return apiError(409, "limit_reached", `You can save up to ${MAX_FIELDS_PER_CUSTOMER} fields.`);
    console.error("[field-mapping] save failed", e);
    return apiError(500, "save_failed", "Could not save the field. Please try again.", true);
  }
}
export const POST = withCsrfCheck(tenantSubdomainFromRequest, post);
