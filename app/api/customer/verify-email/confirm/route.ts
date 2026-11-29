import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { consumeSignupVerificationToken, sendEmailChangedNotice } from "@/lib/email-verification";
import { consumeEmailChangeToken } from "@/lib/profile/email-change";
import { apiError, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 7.5 — consumes a signup_verification token. Named after Module 3.4's
// /api/auth/reset-password/confirm. POST (not a GET side effect) so link-preview bots / mail
// scanners that prefetch the emailed URL can't burn the single-use token: the /verify-email/confirm
// PAGE renders, then its client component POSTs here.
//
// Only ever touches EmailVerificationToken (purpose = signup_verification) for THIS subdomain's
// tenant — a password-reset token, an email_change token, or another tenant's token is "invalid".

const MESSAGES = {
  invalid: "This verification link isn't valid. It may have been mistyped or replaced by a newer link.",
  expired: "This verification link has expired.",
  used: "This verification link has already been used.",
  taken: "That email address is now used by another account, so it cannot be switched to. Request a new change from your profile.",
} as const;

async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  // B-009: the session this browser presents (if any) is the only one that survives a first verification.
  const cookie = (await cookies()).get(tenantSessionCookie.name)?.value;
  let result: { ok: true; alreadyVerified: boolean; credentialsReset: boolean } | { ok: false; reason: keyof typeof MESSAGES } = await consumeSignupVerificationToken(tenant.tenantId, token, cookie ?? null);
  // Module 10.5: the SAME landing page serves the second purpose. Each consumer filters by its own
  // purpose, so a signup token is never accepted as email_change (or vice versa): the signup path
  // answers "invalid" for an email_change token, and only then is the email_change path tried.
  if (!result.ok && result.reason === "invalid") {
    const change = await consumeEmailChangeToken(tenant.tenantId, token);
    if (change.ok) {
      // F-2428: tell the previous address (a notice failure never undoes the change).
      if (change.oldEmail) {
        await sendEmailChangedNotice({ to: change.oldEmail, name: change.name || "there", newEmail: change.newEmail, subdomain: tenant.subdomain }).catch((err) =>
          console.error("[email-change] notice to the previous address failed", err)
        );
      }
      return NextResponse.json({ ok: true, purpose: "email_change", newEmail: change.newEmail });
    }
    if (change.reason !== "invalid") result = change;
  }
  if (!result.ok) {
    return NextResponse.json(
      { error: `token_${result.reason}`, reason: result.reason, message: MESSAGES[result.reason], retryable: false },
      { status: 400 }
    );
  }
  return NextResponse.json({ ok: true, purpose: "signup_verification", alreadyVerified: result.alreadyVerified, credentialsReset: result.credentialsReset });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
