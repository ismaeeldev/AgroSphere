import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { limit } from "@/lib/rate-limit/limit";
import { buildTenantDataExport } from "@/lib/tenant-data-export";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/settings/data-export - F-440. Owner-only download of the whole store's business data as JSON. Read-only (no CSRF
// token needed); rate limited because it is a heavy read; every download is audited.
const PATH = "/dashboard/settings";

async function getHandler(req: NextRequest) {
  let tenantId: string;
  let actor: { id: string; name: string };
  try {
    const ctx = await guardDashboardRoute(["tenant_owner"], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, PATH);
    tenantId = ctx.resolvedTenantId!;
    const u = ctx.session?.user as { id?: string; name?: string | null } | undefined;
    actor = { id: u?.id ?? "", name: u?.name ?? "Owner" };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const rl = await limit({ prefix: "ratelimit:tenant-data-export", key: tenantId, limit: 3, windowSec: 3600, onError: "memory" });
  if (!rl.success) return NextResponse.json({ error: "rate_limited", message: "You can export your data 3 times per hour. Try again later.", retryable: true }, { status: 429 });
  const data = await buildTenantDataExport(tenantId);
  await writeTenantAudit(tenantId, actor, AUDIT_ACTIONS.TENANT_DATA_EXPORTED, { type: "Tenant", id: tenantId });
  const day = data.exportedAt.slice(0, 10);
  return new NextResponse(JSON.stringify(data), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="store-data-${day}.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = withErrorHandling(getHandler);
