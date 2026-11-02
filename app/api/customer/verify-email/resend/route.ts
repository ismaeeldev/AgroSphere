import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { rotateSignupVerificationToken, sendVerificationEmail } from "@/lib/email-verification";
import { checkVerificationEmailRateLimit, VERIFY_EMAIL_WINDOW_SECONDS } from "@/lib/email-verification-rate-limit";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { isCustomerOnlyRoles } from "@/lib/auth/tenant-credentials";
import { apiError, clientIp, normalizeEmail, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";

// Module 7.5 — "Resend verification email". Two callers:
//  - the persistent banner (signed-in customer): the account is the session's — no body needed;
//  - the /verify-email/confirm error state (possibly signed out, e.g. link opened on another
//    device): `{ email }` in the body. That branch answers IDENTICALLY whether or not an unverified
//    customer account with that email exists on this tenant (no account enumeration).
// Rate-limited PER ACCOUNT ((tenantId, email) = one User row) + per IP via Upstash
// (lib/email-verification-rate-limit.ts). The signed-in branch reports 429 honestly (it's their own
// account); the anonymous branch also returns 429 when its key is exhausted — the key is the
// SUBMITTED email, so this reveals nothing about whether an account exists.

const GENERIC_SENT = "If that account still needs verifying, we've sent a new link. Check your inbox.";

async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");
  const { tenantId, subdomain } = tenant;
  const ip = clientIp(req);

  const customer = await getStorefrontCustomer(tenantId);
  let email: string | null;
  if (customer) {
    email = customer.email.toLowerCase();
  } else {
    const body = await req.json().catch(() => null);
    email = normalizeEmail(body?.email);
    if (!email) return apiError(400, "validation_error", "Please enter a valid email address.");
  }

  if (!(await checkVerificationEmailRateLimit(tenantId, email, ip))) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "You've requested several verification emails recently. Please wait a few minutes and try again.",
        retryable: true,
        retryAfterSeconds: VERIFY_EMAIL_WINDOW_SECONDS,
      },
      { status: 429 }
    );
  }

  const user = await withTenantContext(tenantId, (tx) =>
    customer
      ? tx.user.findFirst({ where: { id: customer.id, tenantId }, select: { id: true, name: true, email: true, roles: true, emailVerified: true } })
      : tx.user.findFirst({ where: { email, tenantId }, select: { id: true, name: true, email: true, roles: true, emailVerified: true } })
  );

  if (customer && user?.emailVerified) {
    return NextResponse.json({ ok: true, alreadyVerified: true, message: "Your email is already verified." });
  }

  if (user && !user.emailVerified && isCustomerOnlyRoles(user.roles)) {
    try {
      const storeName =
        (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name || "our store";
      const rawToken = await rotateSignupVerificationToken(tenantId, user.id);
      await sendVerificationEmail({ to: user.email, name: user.name, storeName, subdomain, rawToken });
    } catch (err) {
      console.error("[verify-email/resend] send failed", err);
      if (customer) return apiError(502, "email_send_failed", "We couldn't send the email just now. Please try again shortly.", true);
    }
  }

  if (customer) {
    return NextResponse.json({ ok: true, message: `We've sent a new verification link to ${customer.email}.` });
  }
  return NextResponse.json({ ok: true, message: GENERIC_SENT });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
