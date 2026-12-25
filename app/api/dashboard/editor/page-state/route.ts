import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.4 link picker: GET /api/dashboard/editor/page-state - the page keys this tenant has turned OFF (PageConfig.isEnabled = false), so the picker can warn
// that a link to such a page leads visitors nowhere. Read-only; the tenant always comes from the guard. Absent row = enabled.
async function get(req: NextRequest): Promise<NextResponse> {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const r = await limit({ prefix: "ratelimit:m17-editor-page-state", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-editor-page-state" });
  if (!r.success) return rateLimitedResponse(r.retryAfterSeconds, "Too many requests. Wait a moment and try again.") as NextResponse;
  const rows = await withTenantContext(guard.tenantId, (tx) => tx.pageConfig.findMany({ where: { tenantId: guard.tenantId, isEnabled: false }, select: { pageKey: true }, take: 50 }));
  return NextResponse.json({ disabled: rows.map((x) => x.pageKey) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get));
