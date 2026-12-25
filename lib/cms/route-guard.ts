import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectToLogin, redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";
import { CMS_SETTINGS_PATH } from "./shared";

// Module 9.6 - /dashboard/settings/{branding,content,pages,seo} and /api/dashboard/settings/* guard.
// SRS 3.1.1: tenant_owner, tenant_admin, content_manager. product_manager / order_manager /
// finance_manager are rejected SERVER-SIDE (the nav hiding is cosmetic). No plan gate: available on
// every plan.
export const CMS_ROLES: Role[] = ["content_manager", "tenant_owner", "tenant_admin"];

export interface CmsRouteActor {
  id: string;
  nameSnapshot: string;
}

export async function guardCmsRoute(
  req: NextRequest,
  roles: Role[] = CMS_ROLES
): Promise<{ ok: true; tenantId: string; userId: string; actor: CmsRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      roles,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      CMS_SETTINGS_PATH
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: user.id, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function cmsApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

/** Server-component gate for the settings pages; returns the tenant id. */
export async function guardCmsPage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CMS_ROLES, tenantId, undefined, undefined, "GET", CMS_SETTINGS_PATH);
  } catch (err) {
    return redirectForGuardError(err);
  }
  return tenantId;
}

/**
 * Audit-log a Module 9.6 / 9.7 state change (X2). Runs AFTER the change has committed, so a failing
 * audit insert must not turn a saved edit into a 500 the user would retry: it is logged (no PII) and swallowed.
 */
export async function recordSettingsAudit(
  tenantId: string,
  actor: CmsRouteActor,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, string | number | boolean | string[]> = {}
): Promise<void> {
  try {
    await withTenantContext(tenantId, (tx) =>
      tx.auditLog.create({
        data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action, targetType, targetId, metadata },
      })
    );
  } catch (err) {
    console.error("[settings-audit] could not record", action, err instanceof Error ? err.message : "unknown");
  }
}

// Module 9 image uploads (agents / case studies / storefront CMS) each stream a file to Cloudinary and bump the
// tenant storage counter, so they share ONE per-staff throttle: ratelimit:m9-upload:{tenantId}:{userId}, 30 / 10 min.
// A store outage degrades to a per-process counter, never to an open gate or a hard outage for a legitimate editor.
export const UPLOAD_RATE_LIMIT = { limit: 30, windowSec: 10 * 60 } as const;

/** null = allowed; otherwise the 429 response to return. */
export async function checkUploadRateLimit(tenantId: string, userId: string): Promise<Response | null> {
  const r = await limit({ prefix: "ratelimit:m9-upload", key: `${tenantId}:${userId}`, ...UPLOAD_RATE_LIMIT, onError: "memory", logTag: "m9-upload" });
  return r.success ? null : rateLimitedResponse(r.retryAfterSeconds, "Too many uploads. Wait a moment and try again.");
}

// Module 14 audit - every staff image/label upload used to call `await req.formData()` straight on the request: the whole body
// was buffered BEFORE the 5 MB check (a multi-GB chunked POST), and a non-multipart content type threw a TypeError that surfaced
// as a 500 instead of a 400. This reads through the shared capped reader (cancels the stream at the cap) and answers with the
// standard error shape. Cap = the 5 MB file limit + multipart framing.
export const UPLOAD_MAX_BODY_BYTES = 5 * 1024 * 1024 + 256 * 1024;

/** FormData on success, otherwise the 413 / 400 Response to return (standard {error,message,retryable} shape). */
export async function readUploadFormData(req: Request): Promise<FormData | Response> {
  const fail = (status: number, error: string, message: string) => NextResponse.json({ error, message, retryable: false }, { status });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) return fail(400, "invalid_input", "No file provided.");
  try {
    const { bytes } = await readBodyCapped(req, UPLOAD_MAX_BODY_BYTES);
    return await new Response(bytes as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch (e) {
    if (e instanceof BodyTooLargeError) return fail(413, "file_too_large", "Image must be 5 MB or smaller.");
    return fail(400, "invalid_input", "No file provided.");
  }
}
