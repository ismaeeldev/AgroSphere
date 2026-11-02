import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { ensureConnectAccount, createOnboardingLink } from "@/lib/stripe/connect";

// Module 8.1 (SRS 5.2) — starts / resumes Stripe Express onboarding for the signed-in tenant_owner.
//
// GET on purpose: it is the target of (a) the banner's "Connect Now" link, (b) the return page's
// "Continue Onboarding" link, and (c) Stripe's `refresh_url` redirect when an Account Link has
// expired — (c) is a cross-site top-level navigation, so a CSRF Origin check cannot apply here
// (same reasoning lib/csrf.ts documents for Stripe redirects). Safety comes from: tenant_owner-only
// guard on the session, idempotent account creation (one account per tenant, ever), and the fact
// that the only effect is a redirect to a Stripe-hosted page the owner must then complete.
const CONNECT_PATH = "/dashboard/billing/stripe/connect";

export async function GET(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute(
      ["tenant_owner"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      CONNECT_PATH
    );
    tenantId = ctx.resolvedTenantId!;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const host = req.headers.get("host") ?? req.nextUrl.host;
  const origin = `${req.nextUrl.protocol}//${host}`;

  try {
    const accountId = await ensureConnectAccount(tenantId);
    const link = await createOnboardingLink(accountId, origin);
    return NextResponse.redirect(link.url, 303);
  } catch (err) {
    console.error("[stripe] connect route failed:", err);
    return NextResponse.redirect(`${origin}/dashboard/billing/stripe/return?error=1`, 303);
  }
}
