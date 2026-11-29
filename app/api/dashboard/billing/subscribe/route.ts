import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { GuardError } from "@/lib/guards/types";
import { prisma } from "@/lib/prisma";
import { limit } from "@/lib/rate-limit/limit";
import { tenantOrigin } from "@/lib/stripe/connect";
import { errSummary } from "@/lib/stripe/err-summary";
import { createSubscriptionCheckoutUrl } from "@/lib/billing/subscription-checkout";
import { withErrorHandling } from "@/lib/with-error-handling";

// SD-101: starts the tenant's platform subscription (Stripe Checkout, subscription mode). GET like the Connect link: it is a plain link
// target (billing page button / approval e-mail). Effect is only a redirect to a Stripe-hosted page; tenant_owner + MFA guarded.
const PATH = "/dashboard/billing/subscribe";

async function GETImpl(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute(["tenant_owner"], req.headers.get("x-tenant-id") ?? "", undefined, "dashboard-billing", req.method, PATH);
    tenantId = ctx.resolvedTenantId!;
    if ((ctx.session?.user as { isImpersonation?: boolean } | undefined)?.isImpersonation) {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/billing?stripe=read-only" } });
    }
  } catch (err) {
    if (err instanceof GuardError && err.type === "mfa_required") {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/mfa-required?returnTo=%2Fdashboard%2Fbilling" } });
    }
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
  if (!tenant) return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  const origin = tenantOrigin(tenant.subdomain);
  const rl = await limit({ prefix: "ratelimit:stripe-subscribe", key: tenantId, limit: 10, windowSec: 60, onError: "memory" });
  if (!rl.success) return NextResponse.redirect(`${origin}/dashboard/billing?stripe=unavailable`, 303);
  try {
    const url = await createSubscriptionCheckoutUrl(tenantId, origin);
    return NextResponse.redirect(url ?? `${origin}/dashboard/billing`, 303);
  } catch (err) {
    console.error("[stripe] subscribe route failed:", errSummary(err));
    return NextResponse.redirect(`${origin}/dashboard/billing?stripe=unavailable`, 303);
  }
}

export const GET = withErrorHandling(GETImpl);
