import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { GuardError } from "@/lib/guards/types";
import { prisma } from "@/lib/prisma";
import { limit } from "@/lib/rate-limit/limit";
import { startOnboarding, tenantOrigin } from "@/lib/stripe/connect";
import { errSummary } from "@/lib/stripe/err-summary";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 8.1 (SRS 5.2) — starts / resumes Stripe Express onboarding for the signed-in tenant_owner.
//
// GET on purpose: it is the target of (a) the banner's "Connect Now" link, (b) the return page's
// "Continue Onboarding" link, and (c) Stripe's `refresh_url` redirect when an Account Link has
// expired — (c) is a cross-site top-level navigation, so a CSRF Origin check cannot apply here
// (same reasoning lib/csrf.ts documents for Stripe redirects). Safety comes from: tenant_owner-only
// guard on the session, idempotent account creation (one account per tenant), a per-tenant rate
// limit (audit B6: a hostile page cannot make an owner's browser hammer Stripe), and the fact
// that the only effect is a redirect to a Stripe-hosted page the owner must then complete.
const CONNECT_PATH = "/dashboard/billing/stripe/connect";

async function GETImpl(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute(
      ["tenant_owner"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      "dashboard-billing",
      req.method,
      CONNECT_PATH
    );
    tenantId = ctx.resolvedTenantId!;
    // GET that creates a real Stripe account: impersonation sessions are read-only. Send the admin
    // to the billing page, which explains it (audit B10), instead of a raw JSON 403.
    if ((ctx.session?.user as { isImpersonation?: boolean } | undefined)?.isImpersonation) {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/billing?stripe=read-only" } });
    }
  } catch (err) {
    // SF-B audit: this GET is a plain link target (banner / finance / billing). An owner who has not enrolled two-step verification
    // yet must land on the explained enrolment page, not a raw JSON 403 (they could never reach Stripe onboarding otherwise).
    if (err instanceof GuardError && err.type === "mfa_required") {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/mfa-required?returnTo=%2Fdashboard%2Fbilling" } });
    }
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  // Origin comes from the tenant's own subdomain + ROOT_DOMAIN, never the raw Host header (audit B9).
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
  if (!tenant) return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  const origin = tenantOrigin(tenant.subdomain);
  const errorUrl = `${origin}/dashboard/billing/stripe/return?error=1`;

  const rl = await limit({ prefix: "ratelimit:stripe-connect", key: tenantId, limit: 10, windowSec: 60, onError: "memory" });
  if (!rl.success) return NextResponse.redirect(errorUrl, 303);

  try {
    return NextResponse.redirect(await startOnboarding(tenantId, origin), 303);
  } catch (err) {
    console.error("[stripe] connect route failed:", errSummary(err));
    return NextResponse.redirect(errorUrl, 303);
  }
}

export const GET = withErrorHandling(GETImpl);
