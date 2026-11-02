import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { ACCOUNT_EXISTS_MESSAGE, apiError, clientIp, normalizeEmail } from "@/lib/storefront/customer-api";
import { checkVerificationEmailRateLimit, VERIFY_EMAIL_WINDOW_SECONDS } from "@/lib/email-verification-rate-limit";
import { discardEmailChangeToken, requestEmailChange, sendEmailChangeEmail } from "@/lib/profile/email-change";
import { getCachedTenant } from "@/lib/tenant-cache";

// POST /api/storefront/profile/email-change - Module 10.5 (SRS 4.10.1). Mints an email_change token
// (superseding any earlier pending one) and mails it to the NEW address. Nothing about the account
// changes here; the active email is swapped only by /api/customer/verify-email/confirm.
async function handler(req: NextRequest) {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const body = await req.json().catch(() => null);
  const newEmail = normalizeEmail(body?.email);
  if (!newEmail) return apiError(400, "validation_error", "Please enter a valid email address.");

  // Rate limit BEFORE minting: a throttled request must not supersede the user's pending token.
  if (!(await checkVerificationEmailRateLimit(tenantId, customer.email, clientIp(req)))) {
    return NextResponse.json(
      { error: "rate_limited", message: "You've requested several emails recently. Please wait a few minutes and try again.", retryable: true, retryAfterSeconds: VERIFY_EMAIL_WINDOW_SECONDS },
      { status: 429 }
    );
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
  } catch (err) {
    console.error("[profile/email-change] send failed", err);
    await discardEmailChangeToken(tenantId, result.rawToken).catch(() => undefined);
    return apiError(502, "email_send_failed", "We couldn't send the verification email just now. Please try again shortly.", true);
  }
  return NextResponse.json({ ok: true, newEmail });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
