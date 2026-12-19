import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { InvalidCursorError, listMedia } from "@/lib/cms/media-service";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.5: GET /api/dashboard/media?cursor=&q= - the tenant's own CMS images (50/page, newest first) with size, dimensions, usage and the storage quota.
// guardCmsRoute (owner / admin / content_manager), 60/min/user. withCsrfCheck per 17.17 s5 (Origin, else Referer, required); the tenant comes from the guard, never from the query.
const err = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

async function get(req: NextRequest): Promise<NextResponse> {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const r = await limit({ prefix: "ratelimit:m17-media-list", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-media-list" });
  if (!r.success) return rateLimitedResponse(r.retryAfterSeconds, "Too many media requests. Wait a moment and try again.") as NextResponse;
  const sp = req.nextUrl.searchParams;
  const cursor = sp.get("cursor");
  const q = sp.get("q");
  if ((cursor && cursor.length > 200) || (q && q.length > 80)) return err(400, "validation", "Invalid cursor or search text.");
  try {
    const page = await listMedia(guard.tenantId, { cursor, q });
    return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof InvalidCursorError) return err(400, "validation", "Invalid cursor.");
    throw e;
  }
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get));
