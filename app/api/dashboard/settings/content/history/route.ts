import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { HISTORY_PAGE_SIZE, listPageHistory } from "@/lib/cms/content-service";
import { isPageKey } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.9 (17.17 s5): GET history?pageKey&cursor[&limit<=50]. The page's published versions from PageRevision ONLY (never AuditLog), newest first, cursor-paginated,
// tenant-scoped. guardCmsRoute + withCsrfCheck (Origin, else Referer, required), 60/min/user. `publishedAtLocal` is rendered in the store's timezone.
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

function formatLocal(iso: string, timeZone: string): string {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  return p;
}

async function get(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-history", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-history" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many requests. Wait a moment.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const q = req.nextUrl.searchParams;
  const pageKey = q.get("pageKey");
  if (!pageKey) return fail(400, "validation", "pageKey is required.");
  const pageKeyOk = await resolveEditablePageKey(guard.tenantId, pageKey, isPageKey); // 17.13: custom:<id> only for this tenant
  if (!pageKeyOk) return fail(404, "unknown_page", "Unknown page.");
  const rawLimit = q.get("limit");
  const size = rawLimit === null ? HISTORY_PAGE_SIZE : Number(rawLimit);
  if (!Number.isInteger(size) || size < 1 || size > HISTORY_PAGE_SIZE) return fail(400, "validation", `limit must be 1-${HISTORY_PAGE_SIZE}.`);
  const res = await listPageHistory(guard.tenantId, pageKeyOk, q.get("cursor"), size);
  if (res.kind === "invalid_cursor") return fail(400, "invalid_cursor", "That page cursor is not valid.");
  const timezone = await getTenantTimezone(guard.tenantId);
  return NextResponse.json(
    { revisions: res.revisions.map((r) => ({ ...r, publishedAtLocal: formatLocal(r.publishedAt, timezone) })), next: res.next, timezone },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get));
