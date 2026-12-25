import { NextResponse } from "next/server";

// Module 17 (17.17 section 9.2). The editor cookie is Path=/ and host-only, so an owner who is also testing checkout in ANOTHER tab still
// carries it. The "refuse mutations" rule therefore keys on how the request was made, NOT on cookie presence:
//   - Sec-Fetch-Dest: iframe  (a browser-set, unforgeable-by-script header: the request came from inside the editor canvas), or
//   - X-Editor-Canvas: 1      (set only by the canvas bridge).
// EXPORT ONLY for now: wiring into withCsrfCheck and the storefront POST/PUT/PATCH/DELETE routes is 17.10 step 10.5.
// Webhooks are outside the proxy matcher and never see the cookie.
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isEditorCanvasRequest(req: Request): boolean {
  // x-editor-mutation-block is set by proxy.ts ONLY from a client-sent x-editor-canvas on a mutating request (restrict-only, never grants).
  return (
    req.headers.get("sec-fetch-dest")?.toLowerCase() === "iframe" ||
    req.headers.get("x-editor-canvas") === "1" ||
    req.headers.get("x-editor-mutation-block") === "1"
  );
}

/** null = proceed; otherwise the 403 to return. Safe methods always pass. */
export function assertNotEditorMutation(req: Request): NextResponse | null {
  if (!MUTATING.has(req.method.toUpperCase())) return null;
  if (!isEditorCanvasRequest(req)) return null;
  return NextResponse.json(
    { error: "editor_mutation_blocked", message: "This action is disabled while editing the storefront.", retryable: false },
    { status: 403 }
  );
}
