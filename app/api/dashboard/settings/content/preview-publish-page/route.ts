import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { previewPublishPage } from "@/lib/cms/preview-publish";
import { isPageKey } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.9 (17.17 s5): POST preview-publish-page. READ-ONLY (no writes, no locks, no audit): returns what publishing would change plus the warnings
// shown in the Publish dialog. guardCmsRoute (owner / admin / content_manager) + withCsrfCheck (missing Origin refused); 60/min/user.
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-preview-publish", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-preview-publish" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many requests. Wait a moment.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const text = await req.text().catch(() => "");
  if (text.length > 1024) return fail(413, "payload_too_large", "The request is too large.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, "validation", "Invalid request body.");
  }
  const pageKey = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>).pageKey : undefined;
  if (typeof pageKey !== "string") return fail(400, "validation", "pageKey is required.");
  const pageKeyOk = await resolveEditablePageKey(guard.tenantId, pageKey, isPageKey);
  if (!pageKeyOk) return fail(404, "unknown_page", "Unknown page.");
  return NextResponse.json(await previewPublishPage(guard.tenantId, pageKeyOk), { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
