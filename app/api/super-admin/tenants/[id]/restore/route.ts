import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { restoreTenant } from "@/lib/tenant-lifecycle";
import { demoTenantGuard } from "@/lib/demo/protect";
import { prisma } from "@/lib/prisma";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { withErrorHandling } from "@/lib/with-error-handling";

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
  // SA-A-07: restoring a deleted tenant is the inverse of delete (which needs step-up): same bar.
  const stepUp = enforceStepUp(req, actor?.id);
  if (stepUp) return stepUp;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const demoBlock = await demoTenantGuard(tenantId);
  if (demoBlock) return demoBlock;

  const existing = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
  if (!existing) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }

  const restored = await restoreTenant(tenantId, { id: actor?.id ?? null, name: actor?.name ?? actor?.email ?? null });

  if (!restored) {
    return NextResponse.json(
      {
        error: "not_restorable",
        message: "This tenant is not currently in a deletable/restorable state.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  try {
    await invalidateTenantCache(existing.subdomain);
  } catch (err) {
    console.error(`Tenant cache invalidation failed after restore for ${tenantId}:`, err);
  }

  // B-11: the data is live again; cancel pending export links and erase their stored archives.
  try {
    const { cancelExportLinksForTenant } = await import("@/lib/customer-export-links");
    await cancelExportLinksForTenant(tenantId);
  } catch (err) {
    console.error(`Export link cancel failed after restore for ${tenantId}:`, err);
  }

  // B-07: resume billing that soft delete paused. A failure is reported, never hidden (a restored store must not run unbilled silently).
  try {
    const { setTenantBillingPaused } = await import("@/lib/billing/deletion-billing");
    await setTenantBillingPaused(tenantId, false);
  } catch (err) {
    console.error(`Billing resume failed after restore for ${tenantId}:`, err);
    return NextResponse.json({ success: true, warnings: ["billing_resume_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
