import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { DISCARD_UNDO_WINDOW_SECONDS, discardPage, scheduleDiscardedImageRelease } from "@/lib/cms/content-service";
import { isPageKey } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.9 (17.17 s5): POST discard-page. Deletes every draft and the draft layout of the page; NEVER touches live. guardCmsRoute + withCsrfCheck (Origin required),
// 20/min/tenant, REQUIRED Idempotency-Key (replay row in the same transaction). Returns the dropped drafts' content for the client's 30 s undo; the images they used are
// released by a delayed Inngest event AFTER that window (the daily asset sweep is the backstop). One audit row per real discard (a replay writes none).
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-discard-page", key: guard.tenantId, limit: 20, windowSec: 60, onError: "memory", logTag: "m17-discard-page" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many requests. Wait a moment and try again.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const idemKey = req.headers.get("idempotency-key");
  if (!idemKey || !IDEMPOTENCY_KEY_RE.test(idemKey)) return fail(400, "validation", "An Idempotency-Key header (8-64 letters, digits, - or _) is required.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.pageKey !== "string") return fail(400, "validation", "pageKey is required.");
  const pageKey = await resolveEditablePageKey(guard.tenantId, body.pageKey, isPageKey); // 17.13: custom:<id> only for this tenant
  if (!pageKey) return fail(404, "unknown_page", "Unknown page.");

  let result: Awaited<ReturnType<typeof discardPage>>;
  try {
    result = await discardPage(guard.tenantId, pageKey, { userId: guard.userId, idempotencyKey: idemKey });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail(409, "idempotency_conflict", "A request with this Idempotency-Key is already being processed.");
    throw err;
  }
  if (result.kind === "key_reused") return fail(422, "idempotency_key_reused", "This Idempotency-Key was already used for a different page.");
  if (!result.replayed) {
    if (result.droppedCount > 0 || result.layout) {
      await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.CMS_PAGE_DISCARD, "Page", pageKey, { pageKey, sections: result.droppedCount, layout: !!result.layout });
    }
    void scheduleDiscardedImageRelease(guard.tenantId, result.releaseCandidates);
  }
  logEditorEvent(req, EDITOR_EVENTS.DISCARD, { pageKey, status: 200, sections: result.droppedCount, replayed: !!result.replayed });
  return NextResponse.json(
    { dropped: result.dropped, droppedCount: result.droppedCount, layout: result.layout, draftLayoutVersion: result.draftLayoutVersion, undoWindowSeconds: DISCARD_UNDO_WINDOW_SECONDS, ...(result.replayed ? { replayed: true } : {}) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
