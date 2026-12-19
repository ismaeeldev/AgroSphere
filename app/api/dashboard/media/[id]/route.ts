import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { deleteMediaAsset } from "@/lib/cms/media-service";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.5: DELETE /api/dashboard/media/:id[?freeHistory=1]. 204 when deleted (quota refunded, file purged); 409 in_use {locations} when anything still uses it;
// 404 for an unknown id OR another tenant's id; 403 folder_not_deletable for products/categories/labels. 20/min/user. Origin required (17.17 s5).
const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers: { "Cache-Control": "no-store" } });

async function del(req: NextRequest, ...rest: unknown[]): Promise<NextResponse> {
  const ctx = rest[0] as { params: Promise<{ id: string }> };
  if (!req.headers.get("origin")) return err(403, "invalid_origin", "Missing Origin header.");
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const r = await limit({ prefix: "ratelimit:m17-media-delete", key: `${guard.tenantId}:${guard.userId}`, limit: 20, windowSec: 60, onError: "memory", logTag: "m17-media-delete" });
  if (!r.success) return rateLimitedResponse(r.retryAfterSeconds, "Too many delete requests. Wait a moment and try again.") as NextResponse;
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return err(404, "not_found", "Image not found.");
  const freeHistory = req.nextUrl.searchParams.get("freeHistory") === "1";
  const res = await deleteMediaAsset(guard.tenantId, id, { freeHistory });
  switch (res.kind) {
    case "not_found":
      return err(404, "not_found", "Image not found.");
    case "folder_not_deletable":
      return err(403, "folder_not_deletable", "This image belongs to a product, category or label. Remove it there.");
    case "in_use":
      return err(409, "in_use", res.historyOnly ? "This image is only used in old versions. Free it to delete it." : "This image is still in use.", { locations: res.locations, historyOnly: res.historyOnly });
    case "deleted":
      await writeTenantAudit(guard.tenantId, { id: guard.actor.id, name: guard.actor.nameSnapshot }, freeHistory ? A.MEDIA_HISTORY_FREED : A.MEDIA_ASSET_DELETED, { type: "UploadedAsset", id }, { freedBytes: res.freedBytes });
      logEditorEvent(req, EDITOR_EVENTS.MEDIA_DELETE, { status: 204, freeHistory });
      return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, del));
