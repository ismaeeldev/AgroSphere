import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { demoTenantGuard } from "@/lib/demo/protect";
import { resetTenantOwnerMfa } from "@/lib/mfa-admin-reset";
import { withErrorHandling } from "@/lib/with-error-handling";

// Closing pass F: a tenant owner who lost the authenticator AND all recovery codes is recovered by the platform owner (fresh step-up).
// Identity must be verified out of band first (docs/MFA-RECOVERY-RUNBOOK.md). Password is untouched; the owner re-enrols at next sign-in.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;
  const stepUp = enforceStepUp(req, actor?.id);
  if (stepUp) return stepUp;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;
  const demoBlock = await demoTenantGuard(tenantId);
  if (demoBlock) return demoBlock;
  if (!actor?.id) return NextResponse.json({ error: "unauthorized", message: "Sign in again.", retryable: false }, { status: 401 });
  const r = await resetTenantOwnerMfa({ tenantId, actor: { id: actor.id, name: actor.name, email: actor.email } });
  if (!r.ok) return NextResponse.json({ error: "not_found", message: "Tenant owner not found.", retryable: false }, { status: 404 });
  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
