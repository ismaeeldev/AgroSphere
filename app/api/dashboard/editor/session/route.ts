import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { EDITOR_COOKIE_NAME, EDITOR_COOKIE_OPTIONS, EDITOR_ROLES, EDITOR_TTL_SECONDS, signEditorToken } from "@/lib/cms/editor-token";
import { getFeatureFlag } from "@/lib/billing/feature-flags";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 step 5: POST issues / DELETE clears agrosphere_editor_token for the caller's own tenant.
// guardCmsRoute (roles + tenant match + impersonation read-only rejection for POST/DELETE), CSRF outermost, Origin REQUIRED
// (withCsrfCheck also accepts Referer; the editor session needs a real Origin), 10/min/user.
function killSwitchOn(): boolean {
  return process.env.LIVE_EDITOR_DISABLED === "1";
}

async function guarded(req: NextRequest) {
  if (!req.headers.get("origin")) return { response: cmsApiError(403, "invalid_origin", "Missing Origin header.") };
  const guard = await guardCmsRoute(req, EDITOR_ROLES);
  if (!guard.ok) return { response: guard.response };
  const r = await limit({ prefix: "ratelimit:m17-editor-session", key: `${guard.tenantId}:${guard.userId}`, limit: 10, windowSec: 60, onError: "memory", logTag: "m17-editor-session" });
  if (!r.success) return { response: rateLimitedResponse(r.retryAfterSeconds, "Too many editor session requests. Wait a moment and try again.") };
  return { guard };
}

async function post(req: NextRequest) {
  const g = await guarded(req);
  if (!g.guard) return g.response as NextResponse;
  const { tenantId, userId } = g.guard;
  const denied = (reason: string, message: string, status = 403, code = "editor_disabled") => {
    logEditorEvent(req, EDITOR_EVENTS.SESSION_DENIED, { reason, status });
    return cmsApiError(status, code, message);
  };
  if (killSwitchOn()) return denied("env_kill_switch", "The live editor is disabled.");
  const info = await withTenantContext(tenantId, async (tx) => ({
    tenant: await tx.tenant.findUnique({ where: { id: tenantId }, select: { liveEditorDisabled: true, plan: true } }),
    user: await tx.user.findFirst({ where: { id: userId, tenantId }, select: { sessionVersion: true } }),
  }));
  if (!info.tenant || !info.user) return denied("not_found", "Not allowed.", 403, "forbidden");
  if (info.tenant.liveEditorDisabled) return denied("tenant_kill_switch", "The live editor is disabled for this store.");
  // 17.14 M2: the per-tier live_editor flag, read exactly like the editor page / entry button (a missing flag row or a read error = enabled).
  const flag = await getFeatureFlag(info.tenant.plan, "live_editor").catch(() => null);
  if (flag?.enabled === false) return denied("tier_flag", "The live editor is not available on this plan.");
  const now = Date.now();
  const res = NextResponse.json({ expiresAt: new Date(now + EDITOR_TTL_SECONDS * 1000).toISOString(), buildId: process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" });
  res.cookies.set(EDITOR_COOKIE_NAME, signEditorToken(tenantId, userId, info.user.sessionVersion, now), EDITOR_COOKIE_OPTIONS);
  res.headers.set("Cache-Control", "no-store");
  logEditorEvent(req, EDITOR_EVENTS.SESSION_ISSUED, { status: 200 });
  return res;
}

async function del(req: NextRequest) {
  const g = await guarded(req);
  if (!g.guard) return g.response as NextResponse;
  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(EDITOR_COOKIE_NAME, "", { ...EDITOR_COOKIE_OPTIONS, maxAge: 0 });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, del));
