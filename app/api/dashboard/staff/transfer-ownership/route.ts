import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { decrypt } from "@/lib/encryption";
import { checkMfaVerifyRateLimit, verifyTotpCode } from "@/lib/mfa";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const transferSchema = z.object({
  targetUserId: z.string().min(1),
  mfaCode: z.string().min(6).max(6),
});

// tenant_owner-ONLY, MFA-gated via the CURRENT owner's own TOTP code (not a generic
// mfaContext-based hard gate — the spec requires the code be submitted and verified in THIS
// request body, since "requires the CURRENT owner's MFA confirmation" per SRS 3.1.5 is a
// per-action proof, not a session-level enrollment check alone).
async function handler(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff/transfer-ownership"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null; roles: import("@prisma/client").Role[] };
  const tenantId = guardCtx.resolvedTenantId!;

  const body = await req.json().catch(() => null);
  const parsed = transferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A target staff member and a 6-digit MFA code are required.", retryable: false },
      { status: 400 }
    );
  }
  const { targetUserId, mfaCode } = parsed.data;

  const currentOwner = await withTenantContext(tenantId, (tx) =>
    tx.user.findUnique({ where: { id: actor.id }, select: { mfaEnabled: true, mfaSecret: true } })
  );
  if (!currentOwner?.mfaEnabled || !currentOwner.mfaSecret) {
    return NextResponse.json(
      { error: "mfa_required", message: "Enroll in MFA before transferring ownership.", retryable: false },
      { status: 403 }
    );
  }

  let secret: string;
  try {
    secret = decrypt(currentOwner.mfaSecret);
  } catch {
    return NextResponse.json(
      { error: "mfa_required", message: "Your MFA enrollment is invalid. Re-enroll and try again.", retryable: false },
      { status: 403 }
    );
  }

  // Same shared 10/15min limiter as every other TOTP verification (lib/mfa.ts). This route
  // verified codes with NO rate limit at all, leaving the ownership-transfer MFA confirmation
  // open to unbounded online guessing of the 6-digit code (6.1 final audit).
  const rateLimit = await checkMfaVerifyRateLimit(actor.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many attempts. Try again later.",
        retryable: true,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      },
      { status: 429 }
    );
  }

  const validCode = await verifyTotpCode(secret, mfaCode, actor.id);
  if (!validCode) {
    return NextResponse.json(
      { error: "invalid_mfa_code", message: "Incorrect or expired MFA code.", retryable: true },
      { status: 400 }
    );
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const target = await tx.user.findFirst({ where: { id: targetUserId, tenantId } });
    if (!target || !target.roles.includes("tenant_admin")) return null;

    // Full REPLACEMENT of both users' roles arrays, never additive — per SRS 3.1.5's framing,
    // tenant_owner is a full-access role that supersedes tenant_admin.
    await tx.user.update({
      where: { id: targetUserId },
      data: { roles: ["tenant_owner"], sessionVersion: { increment: 1 } },
    });
    await tx.user.update({
      where: { id: actor.id },
      data: { roles: ["tenant_admin"], sessionVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.OWNERSHIP_TRANSFERRED,
        targetType: "User",
        targetId: targetUserId,
        metadata: { outgoingOwnerId: actor.id, newOwnerId: targetUserId },
      },
    });
    return true;
  });

  if (!result) {
    return NextResponse.json(
      { error: "invalid_target", message: "Target must be an existing tenant_admin on this tenant.", retryable: false },
      { status: 400 }
    );
  }

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
