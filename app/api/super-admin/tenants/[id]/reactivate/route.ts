import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { prisma } from "@/lib/prisma";
import { reactivateTenant } from "@/lib/tenant-lifecycle";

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

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  // The billing-vs-policy_violation gate is THIS route's own job, not reactivateTenant's — the
  // automatic payment-recovery webhook caller (Module 13.1) must remain free to call that shared
  // function unconditionally on its own trigger; only the MANUAL path needs this restriction.
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, suspensionReason: true },
  });
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }
  if (tenant.status === "suspended" && tenant.suspensionReason === "billing") {
    return NextResponse.json(
      {
        error: "billing_reactivation_is_automatic",
        message: "Billing-suspended tenants are reactivated automatically on successful payment, not manually.",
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

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
