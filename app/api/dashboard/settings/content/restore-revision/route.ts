import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { restoreRevision } from "@/lib/cms/content-service";
import { isPageKey, publishNeedsOwnerOrAdmin } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.9 (17.17 s5, s9.9, s9.10): POST restore-revision. Rebuilds the page's DRAFTS and draft layout from a PageRevision; never writes live. guardCmsRoute +
// withCsrfCheck (Origin required), 10/min/user, REQUIRED Idempotency-Key. 409 drafts_exist unless replaceDrafts; 404 revision_not_found (also for another tenant's id
// or another page's revision). Kind C pages and the global header/footer need tenant_owner / tenant_admin, exactly as publish does.
const OWNER_ADMIN = ["tenant_owner", "tenant_admin"] as const;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-restore-revision", key: `${guard.tenantId}:${guard.userId}`, limit: 10, windowSec: 60, onError: "memory", logTag: "m17-restore-revision" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many restores. Wait a moment and try again.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const idemKey = req.headers.get("idempotency-key");
  if (!idemKey || !IDEMPOTENCY_KEY_RE.test(idemKey)) return fail(400, "validation", "An Idempotency-Key header (8-64 letters, digits, - or _) is required.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "validation", "Invalid request body.");
  const { pageKey, revisionId, replaceDrafts } = body;
  if (typeof pageKey !== "string" || typeof revisionId !== "string" || !ID_RE.test(revisionId) || (replaceDrafts !== undefined && typeof replaceDrafts !== "boolean")) return fail(400, "validation", "pageKey and revisionId are required.");
  const pageKeyOk = await resolveEditablePageKey(guard.tenantId, pageKey, isPageKey); // 17.13: custom:<id> only for this tenant
  if (!pageKeyOk) return fail(404, "unknown_page", "Unknown page.");
  if (publishNeedsOwnerOrAdmin(pageKey, false)) {
    const strict = await guardCmsRoute(req, [...OWNER_ADMIN]);
    if (!strict.ok) return strict.response;
  }

  let result: Awaited<ReturnType<typeof restoreRevision>>;
  try {
    result = await restoreRevision(guard.tenantId, pageKeyOk, { userId: guard.userId, revisionId, replaceDrafts: replaceDrafts === true, idempotencyKey: idemKey });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail(409, "idempotency_conflict", "A request with this Idempotency-Key is already being processed.");
    throw err;
  }
  switch (result.kind) {
    case "revision_not_found":
      return fail(404, "revision_not_found", "That version no longer exists.");
    case "drafts_exist":
      return fail(409, "drafts_exist", "This page has unpublished changes. Restoring would replace them.");
    case "key_reused":
      return fail(422, "idempotency_key_reused", "This Idempotency-Key was already used for a different page.");
    case "ok":
      if (!result.replayed) {
        await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.CMS_PAGE_RESTORE, "PageRevision", revisionId, {
          pageKey,
          sections: result.restored.length,
          replacedDrafts: replaceDrafts === true,
          droppedImages: result.dropped.invalidImages.length,
          droppedBlocks: result.dropped.invalidBlocks.length,
        });
      }
      logEditorEvent(req, EDITOR_EVENTS.RESTORE, { pageKey, status: 200, sections: result.restored.length, replayed: !!result.replayed });
      return NextResponse.json(
        { versions: result.versions, draftLayoutVersion: result.draftLayoutVersion, restored: result.restored, dropped: result.dropped, ...(result.replayed ? { replayed: true } : {}) },
        { headers: { "Cache-Control": "no-store" } }
      );
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
