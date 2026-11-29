import { NextRequest, NextResponse } from "next/server";
import { guardAuditRoute } from "@/lib/audit/route-guard";
import { getTenantAuditActors } from "@/lib/audit/tenant-audit-log";
import { TENANT_FILTERABLE_ACTIONS } from "@/lib/audit/action-labels";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET - filter options: current staff + historical actors, and the registry actions a tenant may filter by.
async function GETImpl(req: NextRequest) {
  const guard = await guardAuditRoute(req);
  if (!guard.ok) return guard.response;
  const actors = await getTenantAuditActors(guard.tenantId);
  return NextResponse.json({ actors, actions: TENANT_FILTERABLE_ACTIONS }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
