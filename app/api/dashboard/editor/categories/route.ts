import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";
import { clampProductQuery } from "@/lib/editor/product-picker";

// Module 17.4 link picker (category tab): GET /api/dashboard/editor/categories?q= - a read-only, tenant-scoped search of the tenant's categories
// (id and name only; categories have no slug), 20 per request. guardCmsRoute (owner / admin / content_manager); the tenant always comes from the guard.
const err = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

async function get(req: NextRequest): Promise<NextResponse> {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const r = await limit({ prefix: "ratelimit:m17-editor-categories", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-editor-categories" });
  if (!r.success) return rateLimitedResponse(r.retryAfterSeconds, "Too many requests. Wait a moment and try again.") as NextResponse;
  const q = clampProductQuery(req.nextUrl.searchParams.get("q"));
  if (q === null) return err(400, "validation", "Search text is too long.");
  const rows = await withTenantContext(guard.tenantId, (tx) =>
    tx.category.findMany({
      where: { tenantId: guard.tenantId, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 20,
    })
  );
  return NextResponse.json({ categories: rows }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get));
