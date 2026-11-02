import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const suspendSchema = z.object({
  reason: z.enum(["billing", "policy_violation", "other"]),
  // Required only when reason === "other" — enforced below, not in the schema itself, since Zod's
  // conditional-required-field expression is less readable than a plain follow-up check here.
  detail: z.string().trim().max(1000).optional(),
});

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    // platform_owner-ONLY — SRS 2.2.3 names platform_owner explicitly for every lifecycle action
    // in this file (suspend/reactivate/delete/restore); platform_staff may view but never trigger.
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const body = await req.json().catch(() => null);
  const parsed = suspendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A valid suspension reason is required.", retryable: false },
      { status: 400 }
    );
  }
  const { reason, detail } = parsed.data;
  if (reason === "other" && (!detail || detail.length === 0)) {
    return NextResponse.json(
      { error: "invalid_input", message: "A detail is required when reason is \"other\".", retryable: false },
      { status: 400 }
    );
  }

  let suspended: boolean;
  try {
    suspended = await withPlatformContext(async (tx) => {
      // Same atomic race-closing pattern as Module 5.2's approve/reject: the first statement is a
      // conditional update guarded by current state, checking affected-row count before any
      // further write — two concurrent suspend requests must not both proceed.
      const updated = await tx.tenant.updateMany({
        where: { id: tenantId, status: { not: "suspended" } },
        data: {
          status: "suspended",
          suspensionReason: reason,
          suspensionReasonDetail: reason === "other" ? detail : null,
          suspendedAt: new Date(),
        },
      });
      if (updated.count !== 1) return false;

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_SUSPENDED,
          targetType: "Tenant",
          targetId: tenantId,
          metadata: { reason, detail: reason === "other" ? detail : null },
        },
      });
      return true;
    });
  } catch (err) {
    console.error(`Tenant suspend transaction failed for ${tenantId}:`, err);
    return NextResponse.json(
      { error: "suspend_failed", message: "Suspension could not be completed. Please try again.", retryable: true },
      { status: 500 }
    );
  }

  if (!suspended) {
    return NextResponse.json(
      { error: "already_suspended", message: "This tenant is already suspended.", retryable: false },
      { status: 409 }
    );
  }

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
