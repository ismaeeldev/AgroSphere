import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { publishPage } from "@/lib/cms/content-service";
import { isPageKey, publishNeedsOwnerOrAdmin } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 step 4 (17.17 s5): POST publish-page. guardCmsRoute (owner / admin / content_manager) + withCsrfCheck (missing Origin refused),
// 20/min/tenant, REQUIRED Idempotency-Key (replay row written in the publish transaction, 24 h TTL, response storage = {revisionId} only).
// Kind C pages and the global header/footer need tenant_owner / tenant_admin to PUBLISH (17.17 s9.10). Errors use {error:{code,message,...}}.
const OWNER_ADMIN = ["tenant_owner", "tenant_admin"] as const;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SECTION_KEY_RE = /^(?:global:)?[a-z0-9][a-z0-9-]{0,63}$/;

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  const rl = await limit({ prefix: "ratelimit:m17-publish-page", key: guard.tenantId, limit: 20, windowSec: 60, onError: "memory", logTag: "m17-publish-page" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return fail(429, "rate_limited", "Too many publishes. Wait a moment and try again.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
  }
  const idemKey = req.headers.get("idempotency-key");
  if (!idemKey || !IDEMPOTENCY_KEY_RE.test(idemKey)) return fail(400, "validation", "An Idempotency-Key header (8-64 letters, digits, - or _) is required.");

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "validation", "Invalid request body.");
  const { pageKey, expectedVersions, draftLayoutVersion, liveLayoutHash, includeGlobal } = body;
  const ev = expectedVersions;
  const evOk =
    typeof ev === "object" && ev !== null && !Array.isArray(ev) && Object.keys(ev).length <= 200 &&
    Object.entries(ev).every(([k, v]) => SECTION_KEY_RE.test(k) && ((typeof v === "string" && v.length <= 40) || (typeof v === "number" && Number.isInteger(v))));
  if (typeof pageKey !== "string" || !evOk || typeof draftLayoutVersion !== "string" || draftLayoutVersion.length > 40 || typeof liveLayoutHash !== "string" || liveLayoutHash.length > 64 || (includeGlobal !== undefined && typeof includeGlobal !== "boolean")) {
    return fail(400, "validation", "Invalid publish request.");
  }
  const pageKeyOk = await resolveEditablePageKey(guard.tenantId, pageKey, isPageKey); // 17.13: custom:<id> only when it exists for this tenant
  if (!pageKeyOk) return fail(404, "unknown_page", "Unknown page.");
  const withGlobal = includeGlobal === true;
  if (publishNeedsOwnerOrAdmin(pageKey, withGlobal)) {
    const strict = await guardCmsRoute(req, [...OWNER_ADMIN]);
    if (!strict.ok) return strict.response;
  }

  const started = Date.now();
  let result: Awaited<ReturnType<typeof publishPage>>;
  try {
    result = await publishPage(guard.tenantId, pageKeyOk, {
      userId: guard.userId,
      expectedVersions: ev as Record<string, string | number>,
      draftLayoutVersion,
      liveLayoutHash,
      includeGlobal: withGlobal,
      idempotencyKey: idemKey,
      idempotencyRoute: "publish-page",
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail(409, "idempotency_conflict", "A request with this Idempotency-Key is already being processed.");
    if (err instanceof Error && err.message === "publish_page_conflict") return fail(409, "stale_edit", "The page changed while publishing. Reload and try again.", { sections: [], layout: false });
    logEditorEvent(req, EDITOR_EVENTS.PUBLISH_FAILED, { pageKey, status: 500, durationMs: Date.now() - started });
    throw err;
  }
  const ms = Date.now() - started;
  switch (result.kind) {
    case "stale_edit":
      logEditorEvent(req, EDITOR_EVENTS.PUBLISH_CONFLICT, { pageKey, status: 409, code: "stale_edit", durationMs: ms });
      return fail(409, "stale_edit", "Someone else changed this page since you opened it. Reload to see their version; nothing was published.", { sections: result.sections, layout: result.layout });
    case "layout_conflict":
      logEditorEvent(req, EDITOR_EVENTS.PUBLISH_CONFLICT, { pageKey, status: 409, code: "layout_conflict", durationMs: ms });
      return fail(409, "layout_conflict", "The page's order or visibility was changed elsewhere since you opened it; nothing was published.", { liveLayoutHash: result.liveLayoutHash });
    case "hard_failure":
      logEditorEvent(req, EDITOR_EVENTS.PUBLISH_HARD_FAILURE, { pageKey, status: 422, warnings: result.warnings.length, durationMs: ms });
      return fail(422, "hard_failure", "The page cannot be published until these problems are fixed.", { fields: { warnings: result.warnings } });
    case "key_reused":
      return fail(422, "idempotency_key_reused", "This Idempotency-Key was already used for a different page.");
    case "ok":
      logEditorEvent(req, EDITOR_EVENTS.PUBLISH_OK, { pageKey, status: 200, durationMs: ms, changes: result.changes.length, replayed: !!result.replayed });
      if (!result.replayed) {
        await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.CMS_PAGE_PUBLISH, "PageRevision", result.revisionId, {
          pageKey,
          sections: result.changes.length,
          includeGlobal: withGlobal,
        });
      }
      return NextResponse.json({ revisionId: result.revisionId, changes: result.changes, ...(result.replayed ? { replayed: true } : {}) });
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
