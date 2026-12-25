import { NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { getFeatureFlag } from "@/lib/billing/feature-flags";
import { liveEditorKillSwitchOn } from "./access";

// 17.14 L2: the live-editor kill switches (env LIVE_EDITOR_DISABLED=1, Tenant.liveEditorDisabled, tier flag live_editor) must also stop an already-held editor session
// from saving / publishing. Applied ONLY to routes used solely by the new editor (page-save, publish-page, preview-publish-page, discard-page, restore-revision,
// history, history diff); the classic CMS editor never calls them. A read failure fails open (a missing flag row or DB read error = enabled), like the session route.
export async function liveEditorDisabledResponse(tenantId: string): Promise<NextResponse | null> {
  const deny = (message: string) => NextResponse.json({ error: { code: "editor_disabled", message } }, { status: 403, headers: { "Cache-Control": "no-store" } });
  if (liveEditorKillSwitchOn()) return deny("The live editor is disabled.");
  try {
    const t = await withTenantContext(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { liveEditorDisabled: true, plan: true } }));
    if (t?.liveEditorDisabled) return deny("The live editor is disabled for this store.");
    if (t) {
      const flag = await getFeatureFlag(t.plan, "live_editor").catch(() => null);
      if (flag?.enabled === false) return deny("The live editor is not available on this plan.");
    }
  } catch {
    /* fail open */
  }
  return null;
}
