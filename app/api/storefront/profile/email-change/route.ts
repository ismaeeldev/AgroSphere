import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { ACCOUNT_EXISTS_MESSAGE, apiError, clientIp, normalizeEmail } from "@/lib/storefront/customer-api";
import { checkVerificationEmailRateLimit, VERIFY_EMAIL_WINDOW_SECONDS } from "@/lib/email-verification-rate-limit";
import { discardEmailChangeToken, requestEmailChange, sendEmailChangeEmail, sendEmailChangeNotice } from "@/lib/profile/email-change";
import { getCachedTenant } from "@/lib/tenant-cache";
import { runLoginAttempt } from "@/lib/rate-limit/login-guard";
import { verifyCustomerPassword } from "@/lib/profile/verify-password";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/email-change - Module 10.5 (SRS 4.10.1). Mints an email_change token
// (superseding any earlier pending one) and mails it to the NEW address. Nothing about the account
// changes here; the active email is swapped only by /api/customer/verify-email/confirm.
async function handler(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const body = await req.json().catch(() => null);
  const newEmail = normalizeEmail(body?.email);
  if (!newEmail) return apiError(400, "validation_error", "Please enter a valid email address.");

  // B-010: re-authentication. A stolen/left-open session must not be able to repoint the account email (and then take it over via
  // password reset), so the CURRENT password is required. Same throttle as sign-in (per-IP ceiling + per-account backoff).
  const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
  if (!currentPassword) return apiError(400, "validation_error", "Enter your current password to change your email.");
  let valid = false;
  const guarded = await runLoginAttempt("customer", `${tenantId}:${customer.email.toLowerCase()}:emailchange`, clientIp(req), async () => {
    valid = await verifyCustomerPassword(tenantId, customer.id, currentPassword);
    return valid;
  });
  if ("throttled" in guarded) return guarded.throttled as NextResponse;
  if (!valid) return apiError(403, "invalid_credentials", "Your current password is incorrect.", true);

  // Rate limit BEFORE minting: a throttled request must not supersede the user's pending token.
  if (!(await checkVerificationEmailRateLimit(tenantId, customer.email, clientIp(req)))) {
    return rateLimitedResponse(VERIFY_EMAIL_WINDOW_SECONDS, "You've requested several emails recently. Please wait a few minutes and try again.") as NextResponse;
  }

  const result = await requestEmailChange(tenantId, customer.id, customer.email, newEmail);
  if (!result.ok) {
    if (result.reason === "same") return apiError(409, "same_email", "That is already your account email.");
    return apiError(409, "email_exists", ACCOUNT_EXISTS_MESSAGE);
  }

  const subdomain = req.headers.get("x-tenant-subdomain") ?? "";
  try {
    const cached = await getCachedTenant(subdomain);
    const storeName =
      (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name || cached?.tenantId || "our store";
    await sendEmailChangeEmail({ to: newEmail, name: customer.name, storeName, subdomain, rawToken: result.rawToken });
    // F-1050: warn the current address too (best effort; the change cannot complete without the new address anyway).
    await sendEmailChangeNotice({ to: customer.email, name: customer.name, storeName, newEmail }).catch(() => undefined);
  } catch (err) {
    console.error("[profile/email-change] send failed", err instanceof Error ? err.name : "unknown");
    await discardEmailChangeToken(tenantId, result.rawToken).catch(() => undefined);
    return apiError(502, "email_send_failed", "We couldn't send the verification email just now. Please try again shortly.", true);
  }
  return NextResponse.json({ ok: true, newEmail });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
