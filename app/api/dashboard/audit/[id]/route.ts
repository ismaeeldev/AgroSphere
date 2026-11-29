import { NextRequest, NextResponse } from "next/server";
import { guardAuditRoute, auditApiError } from "@/lib/audit/route-guard";
import { getTenantAuditEntry } from "@/lib/audit/tenant-audit-log";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/audit/[id] - one entry with its larger (capped, redacted) detail payload. The row is
// looked up by id AND the guarded tenant (plus RLS), so another tenant's id is indistinguishable from a
// missing one (404, no existence leak).
async function GETImpl(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardAuditRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return auditApiError(404, "not_found", "Audit entry not found.");
  const entry = await getTenantAuditEntry(guard.tenantId, id);
  if (!entry) return auditApiError(404, "not_found", "Audit entry not found.");
  return NextResponse.json({ entry }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
