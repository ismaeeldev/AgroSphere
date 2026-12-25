// Kept dependency-free so it can be unit tested without Next or the database. A test asserts it equals EDITOR_ROLES in lib/cms/editor-token.ts.
export const EDITOR_ACCESS_ROLES: readonly string[] = ["tenant_owner", "tenant_admin", "content_manager"];

// Module 17.2 access decision, kept PURE so the route guard order is unit-tested without a database. The server wrapper
// (lib/editor/access-server.ts) feeds it real data; app/(editor)/dashboard/editor/layout.tsx and page.tsx call the wrapper.
//
// Order matters: no session -> sign in; wrong tenant / wrong role -> 403 page; THEN the kill switches (env, tenant column, tier flag)
// answer 404 so a disabled editor does not reveal itself to anyone who could not have used it anyway.

export type EditorAccessInput = {
  hasSession: boolean;
  tenantMatches: boolean;
  roles: readonly string[];
  env: Record<string, string | undefined>;
  tenantDisabled: boolean | null | undefined;
  /** FeatureFlag row for (tier, "live_editor"); null/undefined = no row = on. */
  flagEnabled: boolean | null | undefined;
};

export type EditorAccessDecision = "ok" | "unauthenticated" | "forbidden" | "not_found";

export function liveEditorKillSwitchOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.LIVE_EDITOR_DISABLED === "1";
}

export function decideEditorAccess(i: EditorAccessInput): EditorAccessDecision {
  if (!i.hasSession) return "unauthenticated";
  if (!i.tenantMatches) return "unauthenticated";
  if (!i.roles.some((r) => EDITOR_ACCESS_ROLES.includes(r))) return "forbidden";
  if (liveEditorKillSwitchOn(i.env)) return "not_found";
  if (i.tenantDisabled === true) return "not_found";
  if (i.flagEnabled === false) return "not_found";
  return "ok";
}
