// Module 17.14 (M3): structured editor log events. One JSON line per event via lib/logger.ts (requestId + tenantId come from the request headers set by proxy.ts).
// Rules: NO tenant content (block text, urls, alt text), NO tokens, NO emails. Fields are limited to short scalars (status, counts, durations, page key, error code).
import { requestLogger } from "@/lib/logger";

export const EDITOR_EVENTS = {
  SESSION_ISSUED: "editor.session.issued",
  SESSION_DENIED: "editor.session.denied",
  AUTOSAVE_OK: "editor.autosave.ok",
  AUTOSAVE_CONFLICT: "editor.autosave.conflict",
  AUTOSAVE_FAILED: "editor.autosave.failed",
  PUBLISH_OK: "editor.publish.ok",
  PUBLISH_CONFLICT: "editor.publish.conflict",
  PUBLISH_FAILED: "editor.publish.failed",
  PUBLISH_HARD_FAILURE: "editor.publish.hard_failure",
  DISCARD: "editor.discard",
  RESTORE: "editor.restore",
  MEDIA_UPLOAD: "editor.media.upload",
  MEDIA_DELETE: "editor.media.delete",
} as const;
export type EditorEventName = (typeof EDITOR_EVENTS)[keyof typeof EDITOR_EVENTS];

const FIELD_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,31}$/;
/** Keeps only short scalar fields; anything object-shaped or long (could be tenant content) is dropped. Exported for the test. */
export function safeEventFields(fields: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!FIELD_KEY.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 64 && /^[A-Za-z0-9_.:-]*$/.test(v)) out[k] = v;
  }
  return out;
}

/** Fire-and-forget; never throws, never awaits. */
export function logEditorEvent(req: unknown, event: EditorEventName, fields: Record<string, unknown> = {}): void {
  try {
    const log = requestLogger(req);
    const f = safeEventFields(fields);
    if (event.endsWith(".failed") || event.endsWith(".hard_failure") || event.endsWith(".denied") || event.endsWith(".conflict")) log.warn(event, f);
    else log.info(event, f);
  } catch {
    /* telemetry must never break a request */
  }
}
