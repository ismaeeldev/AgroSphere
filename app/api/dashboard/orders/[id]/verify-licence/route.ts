import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/dashboard/orders/[id]/verify-licence - F-1378. Staff record (who, when) that the buyer's applicator licence was checked.
// Idempotent: a second call keeps the first verifier. Only orders that carry a licence can be verified.
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/verify-licence");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!ORDER_ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");
  const outcome = await withTenantContext(tenantId, async (tx) => {
    const o = await tx.order.findFirst({ where: { id, tenantId }, select: { applicatorCredentialRef: true, credentialVerifiedAt: true } });
    if (!o) return "not_found" as const;
    if (!o.applicatorCredentialRef?.trim()) return "no_licence" as const;
    if (o.credentialVerifiedAt) return "already" as const;
    await tx.order.updateMany({ where: { id, tenantId, credentialVerifiedAt: null }, data: { credentialVerifiedAt: new Date(), credentialVerifiedByName: actor.nameSnapshot } });
    return "verified" as const;
  });
  if (outcome === "not_found") return apiError(404, "not_found", "Order not found.");
  if (outcome === "no_licence") return apiError(409, "no_licence", "This order has no applicator licence to verify.");
  if (outcome === "verified") await writeTenantAudit(tenantId, { id: actor.id, name: actor.nameSnapshot }, AUDIT_ACTIONS.ORDER_LICENCE_VERIFIED, { type: "Order", id });
  return NextResponse.json({ success: true, alreadyVerified: outcome === "already" });
}
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
