import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { liveEditorDisabledResponse } from "@/lib/editor/kill-switch-guard";
import { guardCmsRoute } from "@/lib/cms/route-guard";
import { applyLayoutDraft, BLOCK_KEY_RE, PAGE_SAVE_MAX_ADDED, PAGE_SAVE_MAX_SECTIONS, type PageSaveInput } from "@/lib/cms/content-service";
import { isPageKey } from "@/lib/cms/shared";
import { resolveEditablePageKey } from "@/lib/cms/custom-pages";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import { readBodyCapped, BodyTooLargeError } from "@/lib/rag/read-body";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17.6 (17.17 s5): PUT page-save. Draft-only autosave of a page: section values + the draft layout in ONE transaction (applyLayoutDraft).
// guardCmsRoute (owner / admin / content_manager) + withCsrfCheck (missing Origin refused); 40/min/user and 600/min/tenant (17.17 s9.7).
// NO audit row, NO live change, NO cache invalidation. Optional Idempotency-Key makes an add-block retry replay its response.
// Errors: {error:{code,message,fields?}}: 400 validation|cap_exceeded|locked_region|core_not_deletable|invalid_block, 404 unknown_page, 409 stale_edit|key_taken, 413, 429.
const MAX_BODY_BYTES = 256 * 1024;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keyList = (v: unknown, max = 200): string[] | null => (Array.isArray(v) && v.length <= max && v.every((k) => typeof k === "string" && BLOCK_KEY_RE.test(k)) ? (v as string[]) : null);
const tokenOk = (v: unknown): v is string | number => (typeof v === "string" && v.length <= 40) || (typeof v === "number" && Number.isInteger(v));

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const killed = await liveEditorDisabledResponse(guard.tenantId); // 17.14 L2
  if (killed) return killed;
  for (const [prefix, key, max] of [["ratelimit:m17-page-save", `${guard.tenantId}:${guard.userId}`, 40], ["ratelimit:m17-page-save-tenant", guard.tenantId, 600]] as const) {
    const rl = await limit({ prefix, key, limit: max, windowSec: 60, onError: "memory", logTag: "m17-page-save" });
    if (!rl.success) {
      const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
      return fail(429, "rate_limited", "Saving too fast. Wait a moment.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) });
    }
  }
  const started = Date.now();
  const idem = req.headers.get("idempotency-key");
  if (idem !== null && !IDEMPOTENCY_KEY_RE.test(idem)) return fail(400, "validation", "Invalid Idempotency-Key.");

  let raw: unknown;
  try {
    // 17.14 L4: the 256 KB cap is enforced WHILE the stream is read (chunked bodies with no Content-Length cannot slip past), then the bytes are parsed.
    const { bytes } = await readBodyCapped(req, MAX_BODY_BYTES);
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    if (e instanceof BodyTooLargeError) return fail(413, "payload_too_large", "The request is too large.");
    return fail(400, "validation", "Invalid request body.");
  }
  if (!isObj(raw)) return fail(400, "validation", "Invalid request body.");
  const { pageKey, sections, layout } = raw;
  if (typeof pageKey !== "string") return fail(400, "validation", "pageKey is required.");
  const pageKeyOk = await resolveEditablePageKey(guard.tenantId, pageKey, isPageKey); // 17.13: a built-in key, or custom:<id> that exists for THIS tenant (another tenant's id = 404)
  if (!pageKeyOk) return fail(404, "unknown_page", "Unknown page.");
  if (!isObj(sections) || Object.keys(sections).length > PAGE_SAVE_MAX_SECTIONS) return fail(400, "validation", "Invalid sections.");

  const outSections: PageSaveInput["sections"] = {};
  for (const [k, v] of Object.entries(sections)) {
    if (!BLOCK_KEY_RE.test(k) || !isObj(v) || !("values" in v) || !tokenOk(v.expectedVersion)) return fail(400, "validation", "Invalid section.", { fields: { [`sections.${k.slice(0, 64)}`]: "Invalid section entry." } });
    outSections[k] = { values: v.values, expectedVersion: v.expectedVersion };
  }

  let outLayout: PageSaveInput["layout"];
  if (layout !== undefined) {
    const bad = () => fail(400, "validation", "Invalid layout.");
    if (!isObj(layout) || typeof layout.expectedVersion !== "string" || layout.expectedVersion.length > 40 || !isObj(layout.slots)) return bad();
    const slots: Record<string, string[]> = {};
    for (const [name, keys] of Object.entries(layout.slots)) {
      const l = keyList(keys);
      if (!l || !/^[a-z-]{1,32}$/.test(name)) return bad();
      slots[name] = l;
    }
    const hidden = keyList(layout.hidden ?? []);
    const removed = keyList(layout.removed ?? []);
    if (!hidden || !removed) return bad();
    const addedIn = layout.added ?? [];
    if (!Array.isArray(addedIn)) return bad();
    if (addedIn.length > PAGE_SAVE_MAX_ADDED) return fail(400, "cap_exceeded", `At most ${PAGE_SAVE_MAX_ADDED} blocks can be added in one save.`);
    const added: NonNullable<PageSaveInput["layout"]>["added"] = [];
    for (const a of addedIn) {
      if (!isObj(a) || typeof a.key !== "string" || !BLOCK_KEY_RE.test(a.key) || typeof a.type !== "string" || !BLOCK_KEY_RE.test(a.type)) return bad();
      if (a.duplicateOf !== undefined && (typeof a.duplicateOf !== "string" || !BLOCK_KEY_RE.test(a.duplicateOf))) return bad();
      added.push({ key: a.key, type: a.type, ...(a.duplicateOf !== undefined ? { duplicateOf: a.duplicateOf as string } : {}) });
    }
    outLayout = { slots, hidden, removed, added, expectedVersion: layout.expectedVersion };
  }

  let result: Awaited<ReturnType<typeof applyLayoutDraft>>;
  try {
    result = await applyLayoutDraft(guard.tenantId, pageKeyOk, { userId: guard.userId, sections: outSections, layout: outLayout, iconNames: SECTION_ICON_NAMES, idempotencyKey: idem ?? undefined });
  } catch (err) {
    // Two first saves of the same (tenant, page, section) racing outside the page lock cannot happen (advisory lock); a unique violation on the idempotency row means a parallel identical retry.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail(409, "idempotency_conflict", "A request with this Idempotency-Key is already being processed.");
    logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_FAILED, { pageKey, status: 500, durationMs: Date.now() - started });
    throw err;
  }
  const ms = Date.now() - started;
  switch (result.kind) {
    case "ok":
      logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_OK, { pageKey, status: 200, durationMs: ms, sections: Object.keys(outSections).length, replayed: !!result.replayed });
      return NextResponse.json({ versions: result.versions, draftLayoutVersion: result.draftLayoutVersion, ...(result.replayed ? { replayed: true } : {}) });
    case "stale_edit":
      logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_CONFLICT, { pageKey, status: 409, code: "stale_edit", durationMs: ms });
      return fail(409, "stale_edit", "Someone else changed this page since you opened it. Reload to see their version; nothing was saved.", { sections: result.sections, layout: result.layout });
    case "key_taken":
      logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_CONFLICT, { pageKey, status: 409, code: "key_taken", durationMs: ms });
      return fail(409, "key_taken", "That block key is already in use.", { fields: { keys: result.keys } });
    case "key_reused":
      return fail(422, "idempotency_key_reused", "This Idempotency-Key was already used for a different page.");
    case "rejected":
      logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_FAILED, { pageKey, status: result.status, code: result.code, durationMs: ms });
      return fail(result.status, result.code, result.message, result.fields ? { fields: result.fields } : {});
  }
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));
