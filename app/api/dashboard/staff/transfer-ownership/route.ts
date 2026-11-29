import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { decrypt } from "@/lib/encryption";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { applyOwnershipTransfer, InvalidTransferTargetError } from "@/lib/ownership-transfer";
import { withErrorHandling } from "@/lib/with-error-handling";

const transferSchema = z.object({
  targetUserId: z.string().min(1),
  mfaCode: z.string().min(6).max(14), // 6-digit TOTP or a recovery code (DEC-2)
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
    return mfaRateLimitedResponse(rateLimit) as NextResponse;
  }

  const guard14 = await verifyTotpGuarded(secret, mfaCode, actor.id, undefined, { allowRecovery: true });
  const throttled14 = totpGuardResponse(guard14);
  if (throttled14) return throttled14 as NextResponse;
  const validCode = guard14.status === "ok";
  if (!validCode) {
    return NextResponse.json(
      { error: "invalid_mfa_code", message: "Incorrect or expired MFA code.", retryable: true },
      { status: 400 }
    );
  }

  let result: Awaited<ReturnType<typeof applyOwnershipTransfer>> | "invalid_target";
  try {
    result = await withTenantContext(tenantId, (tx) => applyOwnershipTransfer(tx, { tenantId, actor, targetUserId }));
  } catch (err) {
    if (err instanceof InvalidTransferTargetError) result = "invalid_target"; // the transaction rolled back, the actor keeps ownership
    else throw err;
  }

  if (result === "not_owner") {
    return NextResponse.json(
      { error: "forbidden", message: "You are no longer the owner of this store.", retryable: false },
      { status: 403 }
    );
  }
  if (result === "invalid_target") {
    return NextResponse.json(
      { error: "invalid_target", message: "Target must be an existing tenant_admin on this tenant.", retryable: false },
      { status: 400 }
    );
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
