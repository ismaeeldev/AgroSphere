import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";
import { clampProductQuery, toPickerProduct } from "@/lib/editor/product-picker";

// Module 17.12 product picker: GET /api/dashboard/editor/products?q= - a read-only, tenant-scoped search of the tenant's active products
// (id, name, first image only), 20 per request. guardCmsRoute (owner / admin / content_manager); the tenant always comes from the guard.
const err = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

async function get(req: NextRequest): Promise<NextResponse> {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const r = await limit({ prefix: "ratelimit:m17-editor-products", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-editor-products" });
  if (!r.success) return rateLimitedResponse(r.retryAfterSeconds, "Too many requests. Wait a moment and try again.") as NextResponse;
  const q = clampProductQuery(req.nextUrl.searchParams.get("q"));
  if (q === null) return err(400, "validation", "Search text is too long.");
  const rows = await withTenantContext(guard.tenantId, (tx) =>
    tx.product.findMany({
      where: { tenantId: guard.tenantId, isActive: true, archivedAt: null, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) },
      select: { id: true, name: true, images: true },
      orderBy: { name: "asc" },
      take: 20,
    })
  );
  return NextResponse.json({ products: rows.map(toPickerProduct) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get));
