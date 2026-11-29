import { NextRequest, NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { hashSessionToken } from "@/lib/auth/session-token";
import { clientIp } from "@/lib/rate-limit/ip";
import { runLoginAttempt } from "@/lib/rate-limit/login-guard";
import { checkNewPasswordPolicy } from "@/lib/password-policy";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { defaultResetSender, tenantOrigin } from "@/lib/password-reset-service";
import { escapeHtml } from "@/lib/resend";
import { withEmailTenant } from "@/lib/demo/email-policy";

// POST /api/storefront/profile/security - SF2 account security for the signed-in CUSTOMER of THIS store.
//   { action: "change_password", currentPassword, newPassword }  -> verifies the current password (same login throttle as sign-in:
//        per-IP ceiling + per-account backoff, so this is no password-guessing oracle), stores the new hash, bumps sessionVersion and
//        deletes every OTHER session; the session making the request is re-stamped with the new version so the farmer stays signed in.
//   { action: "sign_out_others" }                                -> same revocation, no password change.
// Both write an audit row; a password change also sends the "your password was changed" notice (never to a new address: the account email).
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("change_password"), currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8).max(128) }),
  z.object({ action: z.literal("sign_out_others") }),
]);

async function handler(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, "validation_error", "Enter your current password and a new password of at least 8 characters.");
  const input = parsed.data;

  const token = (await cookies()).get(tenantSessionCookie.name)?.value;
  const currentHash = token ? hashSessionToken(token) : null;

  if (input.action === "change_password") {
    const policy = checkNewPasswordPolicy(input.newPassword, customer.email);
    if (!policy.ok) return apiError(400, "validation_error", policy.message);
    if (input.newPassword === input.currentPassword) return apiError(400, "validation_error", "Choose a new password that is different from your current one.");

    // The current-password check goes through the login guard: a throttled request never evaluates the password.
    let valid = false;
    const guarded = await runLoginAttempt("customer", `${tenantId}:${customer.email.toLowerCase()}`, clientIp(req.headers), async () => {
      const row = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { id: customer.id, tenantId }, select: { passwordHash: true } }));
      valid = row?.passwordHash ? await bcrypt.compare(input.currentPassword, row.passwordHash) : false;
      return valid;
    });
    if ("throttled" in guarded) return guarded.throttled as NextResponse;
    if (!valid) return apiError(401, "invalid_credentials", "Your current password is incorrect.", true);
  } else {
    const rl = await runLoginAttempt("customer", `${tenantId}:${customer.email.toLowerCase()}:signout`, clientIp(req.headers), async () => true);
    if ("throttled" in rl) return rl.throttled as NextResponse;
  }

  const newHash = input.action === "change_password" ? await bcrypt.hash(input.newPassword, 10) : null;
  const revoked = await withTenantContext(tenantId, async (tx) => {
    const updated = await tx.user.update({
      where: { id: customer.id },
      data: { sessionVersion: { increment: 1 }, ...(newHash ? { passwordHash: newHash } : {}) },
      select: { sessionVersion: true },
    });
    // Every other session goes; this one is re-stamped with the new version so the customer stays signed in.
    const gone = await tx.session.deleteMany({ where: { userId: customer.id, ...(currentHash ? { sessionToken: { not: currentHash } } : {}) } });
    if (currentHash) await tx.session.updateMany({ where: { userId: customer.id, sessionToken: currentHash }, data: { sessionVersionAtCreation: updated.sessionVersion } });
    await tx.auditLog.create({
      data: {
        actorUserId: customer.id,
        actorNameSnapshot: customer.name || customer.email,
        tenantId,
        action: AUDIT_ACTIONS.ACCOUNT_PASSWORD_CHANGED,
        targetType: "User",
        targetId: customer.id,
        metadata: { audience: "customer", kind: input.action === "change_password" ? "password" : "sign_out_others", otherSessionsRevoked: gone.count },
      },
    });
    return gone.count;
  });

  if (input.action === "change_password") {
    const subdomain = req.headers.get("x-tenant-subdomain") ?? "";
    after(async () => {
      try {
        const signIn = `${tenantOrigin(subdomain)}/login`;
        const lead = "The password for your account on this store was just changed from your profile, and your other devices were signed out.";
        const warn = "If this was not you, reset your password right away from the sign-in page.";
        const mail = {
          subject: "Your password was changed",
          html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:520px;line-height:1.5"><p>${lead}</p><p>${warn}</p><p style="font-size:13px"><a href="${escapeHtml(signIn)}">${escapeHtml(signIn)}</a></p></div>`,
          text: `${lead}

${warn}

${signIn}
`,
        };
        await withEmailTenant(tenantId, () => defaultResetSender({ to: customer.email, ...mail }));
      } catch {
        /* best effort: the change itself already happened */
      }
    });
  }
  return NextResponse.json({ ok: true, otherSessionsRevoked: revoked }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
