import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { badRequest, requirePlatformOwner, requirePlatformOwnerStepUp } from "@/lib/billing/owner-route";
import { withErrorHandling } from "@/lib/with-error-handling";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { loadAdminAiOverview } from "@/lib/ai/byok/admin";
import { clearTrialSettingsCache, getTrialSettings, validateTrialSettings } from "@/lib/ai/byok/trial-settings";

// AI BYOK Super Admin (R-29): free-trial settings with validated ranges (also enforced by DB CHECK constraints), every change audited
// with before/after, MFA step-up on writes, platform_owner only. The overview carries usage TOTALS only: no key material, no key status.
const noStore = { "Cache-Control": "no-store" };

async function getHandler() {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  return NextResponse.json(await loadAdminAiOverview(), { headers: noStore });
}

async function putHandler(req: NextRequest) {
  const g = await requirePlatformOwnerStepUp(req);
  if ("response" in g) return g.response;
  const raw: unknown = await req.json().catch(() => null);
  const v = validateTrialSettings(raw);
  if (!v.ok) return badRequest(v.message, { field: v.field });
  const before = await getTrialSettings();
  const next = v.value;
  await withPlatformContext(async (tx) => {
    await tx.platformAiTrialSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...next, updatedBy: g.actor.id },
      update: { ...next, updatedBy: g.actor.id },
    });
    await tx.auditLog.create({
      data: { actorUserId: g.actor.id, actorNameSnapshot: g.actor.name, tenantId: null, action: AUDIT_ACTIONS.AI_TRIAL_SETTINGS_CHANGED, targetType: "PlatformAiTrialSettings", targetId: "default", metadata: { before: { ...before, transitionAt: before.transitionAt?.toISOString() ?? null }, after: { ...next, transitionAt: next.transitionAt?.toISOString() ?? null } } as never },
    });
  });
  clearTrialSettingsCache();
  return NextResponse.json(await loadAdminAiOverview(), { headers: noStore });
}

export const GET = withErrorHandling(getHandler);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, putHandler));
