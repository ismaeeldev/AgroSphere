import { NextRequest, NextResponse } from "next/server";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { CUSTOMERS_PATH, NON_CUSTOMER_ROLES } from "@/lib/customers/shared";
import { getAiActivity } from "@/lib/customers/queries";
import { requirePlan } from "@/lib/guards/require-plan";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET - chat/diagnosis history for one customer. BUSINESS plan only, enforced here server-side
// (the locked tab card is presentation; this is the gate).
async function GETImpl(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardCustomersRoute(req, `${CUSTOMERS_PATH}/ai-activity`);
  if (!guard.ok) return guard.response;
  if (!(await requirePlan(guard.tenantId, "business"))) {
    return customerApiError(403, "plan_upgrade_required", "AI chat and diagnosis history is available on the Business plan.", {
      requiredPlan: "business",
    });
  }
  const { id } = await ctx.params;
  const exists = await withTenantContext(guard.tenantId, (tx) =>
    tx.user.findFirst({ where: { id, tenantId: guard.tenantId, roles: { has: "customer" }, NOT: { roles: { hasSome: [...NON_CUSTOMER_ROLES] } } }, select: { id: true } })
  );
  if (!exists) return customerApiError(404, "not_found", "Customer not found.");
  return NextResponse.json(await getAiActivity(guard.tenantId, id), { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
