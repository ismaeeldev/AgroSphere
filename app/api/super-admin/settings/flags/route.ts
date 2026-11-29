import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { badRequest, requirePlatformOwner, requirePlatformOwnerStepUp } from "@/lib/billing/owner-route";
import { loadFlagOverrideState, setRollout, setTenantOverride } from "@/lib/platform-settings/flag-overrides";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.3 follow-up - per-tenant feature-flag overrides and rollout percent. platform_owner only; writes need a fresh MFA step-up.
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("override"), tenantId: z.string().min(1).max(64), featureKey: z.string().min(1).max(64), enabled: z.boolean().nullable(), reason: z.string().max(300).optional(), expiresAt: z.string().max(40).optional() }),
  z.object({ kind: z.literal("rollout"), featureKey: z.string().min(1).max(64), percent: z.number().nullable() }),
]);

async function getHandler() {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  return NextResponse.json(await loadFlagOverrideState(), { headers: { "Cache-Control": "no-store" } });
}

async function putHandler(req: NextRequest) {
  const g = await requirePlatformOwnerStepUp(req);
  if ("response" in g) return g.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("The feature flag change is malformed.");
  const d = parsed.data;
  const res = d.kind === "override" ? await setTenantOverride(d.tenantId, d.featureKey, d.enabled, g.actor, { reason: d.reason, expiresAt: d.expiresAt ? new Date(d.expiresAt) : null }) : await setRollout(d.featureKey, d.percent, g.actor);
  if (res.ok) return NextResponse.json({ success: true, changed: res.changed, cacheInvalidated: res.cacheInvalidated });
  return NextResponse.json({ error: res.code === "invalid" ? "invalid_input" : "not_found", message: res.message, retryable: false }, { status: res.code === "invalid" ? 400 : 404 });
}

export const GET = withErrorHandling(getHandler);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, putHandler));
