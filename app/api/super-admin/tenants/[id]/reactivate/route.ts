import { sendReactivationNotice } from "@/lib/notifications/tenant-status-notices";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { prisma } from "@/lib/prisma";
import { reactivateTenant } from "@/lib/tenant-lifecycle";
import { demoTenantGuard } from "@/lib/demo/protect";
import { enforceStepUp } from "@/lib/guards/step-up";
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
  const stepUp = enforceStepUp(req, actor?.id); // reactivation restores a tenant's ordering: fresh MFA step-up required
  if (stepUp) return stepUp;
  const reqBody = (await req.json().catch(() => null)) as { overrideBilling?: unknown; reason?: unknown } | null;
  const overrideBilling = reqBody?.overrideBilling === true;
  const overrideReason = typeof reqBody?.reason === "string" ? reqBody.reason.trim() : "";

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const demoBlock = await demoTenantGuard(tenantId);
  if (demoBlock) return demoBlock;

  // The billing-vs-policy_violation gate is THIS route's own job, not reactivateTenant's — the
  // automatic payment-recovery webhook caller (Module 13.1) must remain free to call that shared
  // function unconditionally on its own trigger; only the MANUAL path needs this restriction.
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, suspensionReason: true, deletedAt: true, name: true, ownerEmail: true },
  });
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }
  if (tenant.deletedAt !== null) {
    return NextResponse.json(
      { error: "tenant_deleted", message: "A deleted tenant cannot be reactivated. Restore it first.", retryable: false },
      { status: 409 }
    );
  }
  if (tenant.status === "suspended" && tenant.suspensionReason === "billing" && overrideBilling) {
    if (overrideReason.length < 10 || overrideReason.length > 1000) {
      return NextResponse.json(
        { error: "invalid_input", message: "A reason of at least 10 characters is required to override a billing suspension.", retryable: false },
        { status: 400 }
      );
    }
    const done = await reactivateTenant(tenantId, "billing_override", { id: actor?.id ?? null, name: actor?.name ?? actor?.email ?? null }, overrideReason);
    if (!done) {
      return NextResponse.json({ error: "not_suspended", message: "This tenant is not currently suspended.", retryable: false }, { status: 409 });
    }
    return NextResponse.json({ success: true });
  }
  if (tenant.status === "suspended" && tenant.suspensionReason === "billing") {
    return NextResponse.json(
      {
        error: "billing_reactivation_is_automatic",
        message: "Billing-suspended tenants are reactivated automatically on successful payment. Use the owner override with a reason if payment was received off-platform.",
        retryable: false,
      },
      { status: 400 }
    );
  }

  const reactivated = await reactivateTenant(tenantId, "manual", {
    id: actor?.id ?? null,
    name: actor?.name ?? actor?.email ?? null,
  });

  if (!reactivated) {
    return NextResponse.json(
      { error: "not_suspended", message: "This tenant is not currently suspended.", retryable: false },
      { status: 409 }
    );
  }

  if (tenant.ownerEmail) {
    await sendReactivationNotice({ to: tenant.ownerEmail, tenantName: tenant.name }).catch((err) => console.error(`Reactivation notice failed for ${tenantId}:`, (err as Error)?.message)); // F-602
  }
  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
