import { NextRequest, NextResponse } from "next/server";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { GuardError } from "@/lib/guards/types";
import { prisma } from "@/lib/prisma";
import { limit } from "@/lib/rate-limit/limit";
import { createDashboardLink, tenantOrigin } from "@/lib/stripe/connect";
import { errSummary } from "@/lib/stripe/err-summary";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 8.1 (audit B2) — redirects the tenant_owner to THEIR OWN Stripe Express dashboard via a
// single-use login link (a static express_login URL is a generic sign-in page). Read-only effect:
// no account is created here; with no account the owner is sent to the Connect flow instead.
const PATH = "/dashboard/billing/stripe/dashboard";

async function GETImpl(req: NextRequest) {
  let tenantId: string;
  try {
    const ctx = await guardDashboardRoute(["tenant_owner"], req.headers.get("x-tenant-id") ?? "", undefined, "dashboard-billing", req.method, PATH);
    tenantId = ctx.resolvedTenantId!;
    if ((ctx.session?.user as { isImpersonation?: boolean } | undefined)?.isImpersonation) {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/billing?stripe=read-only" } });
    }
  } catch (err) {
    // Plain link target: an owner without two-step verification goes to the enrolment page, not a raw JSON 403.
    if (err instanceof GuardError && err.type === "mfa_required") {
      return new NextResponse(null, { status: 303, headers: { Location: "/dashboard/mfa-required?returnTo=%2Fdashboard%2Fbilling" } });
    }
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true, stripeConnectAccountId: true } });
  if (!tenant) return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  const origin = tenantOrigin(tenant.subdomain);
  if (!tenant.stripeConnectAccountId) return NextResponse.redirect(`${origin}/api/dashboard/billing/stripe/connect`, 303);

  const rl = await limit({ prefix: "ratelimit:stripe-connect", key: tenantId, limit: 10, windowSec: 60, onError: "memory" });
  if (!rl.success) return NextResponse.redirect(`${origin}/dashboard/billing?stripe=unavailable`, 303);

  try {
    return NextResponse.redirect(await createDashboardLink(decryptAccountId(tenant.stripeConnectAccountId) as string, origin), 303);
  } catch (err) {
    console.error("[stripe] dashboard link failed:", errSummary(err));
    // Dead (deauthorised) account: the Connect route resets it and onboards a fresh one.
    return NextResponse.redirect(`${origin}/dashboard/billing/stripe/return?error=1`, 303);
  }
}

export const GET = withErrorHandling(GETImpl);
