// Module 17 step 1 (17.3): the ONE decision for "may this response be framed by the same origin (the editor canvas)?". Pure and
// edge-safe so it is unit-testable without Next. proxy.ts verifies the HMAC (verifyEditorTokenEdge) and passes the result in.
// Everything not explicitly allowed here keeps frame-ancestors 'none' + X-Frame-Options: DENY.
export interface EditorFramingInput {
  method: string;
  pathname: string;
  /** Value of the `__edit` query parameter (null when absent). */
  editParam: string | null;
  secFetchDest: string | null;
  secFetchSite: string | null;
  /** tenantId from a signature-valid, unexpired editor token, or null. */
  tokenTenantId: string | null;
  /** The tenant the proxy resolved from the host. */
  tenantId: string | null;
  tenantDisabled: boolean | undefined;
  /** process.env.LIVE_EDITOR_DISABLED */
  envDisabled: string | undefined;
}

export function allowEditorFraming(i: EditorFramingInput): boolean {
  if (i.method !== "GET") return false;
  if (i.envDisabled === "1") return false;
  if (i.tenantDisabled) return false;
  if (i.editParam !== "1") return false;
  if (i.secFetchDest !== "iframe" || i.secFetchSite !== "same-origin") return false;
  if (!i.tenantId || !i.tokenTenantId || i.tokenTenantId !== i.tenantId) return false;
  // Storefront pages only: never the dashboard or any API route.
  if (i.pathname === "/dashboard" || i.pathname.startsWith("/dashboard/") || i.pathname === "/api" || i.pathname.startsWith("/api/")) return false;
  return true;
}

/** The editor shell itself (route group (editor)) embeds the storefront, so its CSP gets frame-src 'self'. */
export function isEditorShellPath(pathname: string): boolean {
  return pathname === "/dashboard/editor" || pathname.startsWith("/dashboard/editor/");
}
