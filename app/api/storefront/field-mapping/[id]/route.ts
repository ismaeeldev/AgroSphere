import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { deleteFieldData } from "@/lib/field-mapping/service";

// DELETE /api/storefront/field-mapping/[id] - genuine hard delete. Ownership is part of the delete's WHERE
// (id + tenant + this customer), so another customer's id is indistinguishable from a missing one: 404.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

async function del(req: NextRequest, ctx: unknown): Promise<NextResponse> {
  const r = await resolveCheckoutCaller(req);
  if (!r.ok) return r.response;
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  const notFound = () => apiError(404, "not_found", "Field not found.");
  if (!ID_PATTERN.test(id)) return notFound();
  const ok = await deleteFieldData(r.caller.tenantId, r.caller.customer.id, id);
  return ok ? NextResponse.json({ ok: true }) : notFound();
}
export const DELETE = withCsrfCheck(tenantSubdomainFromRequest, del);
