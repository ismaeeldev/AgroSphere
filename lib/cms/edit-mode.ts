import { headers } from "next/headers";
import { verifyEditorSession } from "@/lib/cms/editor-token";
import { EDITOR_CANVAS_HEADER } from "@/lib/cms/edit-mode-header";
import { isPreviewActiveFor } from "@/lib/cms/preview-token";

// Module 17 step 2 (17.3 "Edit mode on the storefront"). The ONE decision for "render DRAFT content, uncached, for this request".
// proxy.ts sets EDITOR_CANVAS_HEADER on the forwarded request ONLY when allowEditorFraming() said yes (valid editor cookie for this tenant,
// ?__edit=1, GET, iframe + same-origin fetch metadata) and strips any client-sent copy on every other request. A reader additionally
// re-verifies the editor session itself (defence in depth), so the header alone never unlocks drafts.
export { EDITOR_CANVAS_HEADER };

/** Pure decision (unit-testable): the trusted proxy header AND a verified editor session for this tenant. */
export function decideEditMode(i: { canvasHeader: string | null | undefined; sessionValid: boolean }): boolean {
  return i.canvasHeader === "1" && i.sessionValid;
}

/** True when this request is the editor's iframe canvas for `tenantId`. Never throws (outside a request scope it is false). */
export async function isEditModeFor(tenantId: string): Promise<boolean> {
  try {
    const h = await headers();
    if (h.get(EDITOR_CANVAS_HEADER) !== "1") return false;
    return decideEditMode({ canvasHeader: "1", sessionValid: (await verifyEditorSession(tenantId)) !== null });
  } catch {
    return false;
  }
}

/** Drafts + no Data Cache: a valid preview token OR edit mode. Every CMS-controlled storefront reader branches on this BEFORE unstable_cache. */
export async function isDraftReadFor(tenantId: string): Promise<boolean> {
  return (await isPreviewActiveFor(tenantId)) || (await isEditModeFor(tenantId));
}
