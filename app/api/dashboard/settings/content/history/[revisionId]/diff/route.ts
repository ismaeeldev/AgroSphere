import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { diffRevisionAgainstLive } from "@/lib/cms/content-service";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.9: GET history/:revisionId/diff - READ-ONLY field-level "what changed" between a PageRevision and the page's current live content. Tenant-scoped (another
// tenant's id is 404 revision_not_found). guardCmsRoute + withCsrfCheck, 60/min/user.
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

async function get(req: NextRequest, ctx: { params: Promise<{ revisionId: string }> }) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-history", key: `${guard.tenantId}:${guard.userId}`, limit: 60, windowSec: 60, onError: "memory", logTag: "m17-history" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many requests. Wait a moment.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const { revisionId } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(revisionId)) return fail(404, "revision_not_found", "That version no longer exists.");
  const diff = await diffRevisionAgainstLive(guard.tenantId, revisionId);
  if (!diff) return fail(404, "revision_not_found", "That version no longer exists.");
  return NextResponse.json(diff, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, get as never));
