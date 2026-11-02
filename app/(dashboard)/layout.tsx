import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ImpersonationBanner } from "@/components/dashboard/layout/ImpersonationBanner";
import { DashboardSidebar } from "@/components/dashboard/layout/DashboardSidebar";
import { DashboardTopbar } from "@/components/dashboard/layout/DashboardTopbar";
import { StripeOnboardingBanner } from "@/components/dashboard/billing/StripeOnboardingBanner";
import { LowStockBanner } from "@/components/dashboard/layout/LowStockBanner";
import { auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { getDashboardThemeCss } from "@/lib/theme/dashboard-theme";

// Module 6.1 — replaces the Module 1.4 placeholder. This is the generic SHELL-level guard call
// every /dashboard/* route passes through on its way to rendering. It is DELIBERATELY permissive:
// it admits ALL SIX tenant staff roles, and passes NO mfaContext.
//
// ---- Why no mfaContext here (read before "fixing" this) ----
// guardDashboardRoute's requireMfaStep is a no-op whenever mfaContext is undefined (see
// lib/guards/require-mfa.ts / lib/guards/index.ts's own doc comments) — so this call NEVER
// throws GuardError("mfa_required"). That is correct, not an oversight: hard-blocking the entire
// Dashboard shell on MFA would lock out every non-owner role too, and content_manager/
// order_manager/etc. never need MFA to use shared routes like /dashboard/account. The ONLY two
// call sites in this whole app that pass a real mfaContext are /dashboard/billing's own
// page-level guard call (Module 9) and the staff-removal route built in this same module
// (app/api/dashboard/staff/[id]/route.ts, DELETE) — each handles its OWN mfa_required branch,
// redirecting to /dashboard/account. Do NOT add an mfa_required branch below; it can never fire
// from this specific call.
export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // /dashboard/login and /dashboard/403 are reachable without the authenticated shell/guard, for
  // the identical reason Module 5.1's PlatformLayout exempts /super-admin/login: an
  // unauthenticated visitor hitting the guard's own unauthenticated->redirect("/dashboard/login")
  // target would otherwise loop against itself, and the sidebar/topbar chrome is nonsensical on
  // either screen. x-pathname is set by proxy.ts, the same mechanism 5.1 relies on.
  //
  // /dashboard/accept-invite is exempt for the same reason: the invitee has NO account yet, so
  // the guard below could only ever bounce them to /dashboard/login — Module 6.1's final audit
  // confirmed live that the whole invite-onboarding flow was unreachable because of this. The
  // page's only authority is the invite token, validated server-side by the accept-invite route.
  const requestHeaders = await headers();
  const pathname = requestHeaders.get("x-pathname") ?? "";
  if (
    pathname.startsWith("/dashboard/login") ||
    pathname.startsWith("/dashboard/403") ||
    pathname.startsWith("/dashboard/accept-invite")
  ) {
    return <ErrorBoundary>{children}</ErrorBoundary>;
  }

  const session = await auth();
  // The tenant resolved from the SUBDOMAIN (proxy.ts), not the session's own tenantId — passing
  // session.user.tenantId here (the original code) made requireTenantMatch compare the session
  // against itself, a tautology that could never detect a mismatch. Same source every
  // /api/dashboard/* route already uses.
  const resolvedTenantId = requestHeaders.get("x-tenant-id");

  try {
    if (!session?.user || !resolvedTenantId) {
      throw new GuardError("unauthenticated", "Not signed in.");
    }
    await guardDashboardRoute(
      [
        "tenant_owner",
        "tenant_admin",
        "order_manager",
        "finance_manager",
        "product_manager",
        "content_manager",
      ],
      resolvedTenantId
    );
  } catch (err) {
    if (err instanceof GuardError) {
      if (err.type === "unauthenticated") redirect("/dashboard/login");
      if (err.type === "forbidden") redirect("/dashboard/403");
      // tenant_mismatch: requireTenantMatch itself already performs the force-logout-and-redirect
      // side effect (Session-row deletion) before throwing — nothing further to do here beyond
      // letting the thrown error propagate into a safe fallback redirect, in case that side
      // effect's own redirect somehow didn't already short-circuit the request.
      if (err.type === "tenant_mismatch") redirect("/dashboard/login");
      // plan_required: this shell call never passes minimumPlan, so this branch is unreachable
      // here (it only fires from a specific plan-gated page's OWN guard call) — included only so
      // this catch is exhaustive over every GuardErrorType, not a silent fallthrough.
      if (err.type === "plan_required") redirect("/dashboard");
    }
    redirect("/dashboard/login");
  }

  let banner: React.ReactNode = null;
  if (session.user.isImpersonation && session.user.impersonationTenantId) {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(tenantSessionCookie.name)?.value;
    const [sessionRow, tenant] = await Promise.all([
      sessionToken ? prisma.session.findUnique({ where: { sessionToken }, select: { expires: true } }) : null,
      prisma.tenant.findUnique({ where: { id: session.user.impersonationTenantId }, select: { name: true } }),
    ]);
    if (sessionRow && tenant) {
      banner = <ImpersonationBanner tenantName={tenant.name} expiresAt={sessionRow.expires.toISOString()} />;
    }
  }

  // Module 8.1 — Stripe onboarding gate, tenant_owner only (a non-owner can't act on it). Skipped on
  // the Stripe return page itself, which re-checks Stripe and syncs the flag during its own render
  // (this layout reads the flag before that sync, so showing it there could flash stale).
  let stripeBanner: React.ReactNode = null;
  if (
    session.user.roles.includes("tenant_owner") &&
    !session.user.isImpersonation &&
    !pathname.startsWith("/dashboard/billing/stripe/return")
  ) {
    const stripeState = await prisma.tenant.findUnique({
      where: { id: resolvedTenantId! },
      select: { stripeOnboardingComplete: true, stripeConnectAccountId: true, stripeDetailsSubmitted: true },
    });
    if (stripeState && !stripeState.stripeOnboardingComplete) {
      stripeBanner = <StripeOnboardingBanner
          hasAccount={stripeState.stripeConnectAccountId !== null}
          detailsSubmitted={stripeState.stripeDetailsSubmitted}
        />;
    }
  }

  // Module 9.7: Dashboard theme injection (mirrors 9.6 step 2a). Only here: Super Admin never reads it.
  const themeCss = await getDashboardThemeCss(resolvedTenantId!);
  const brand = await prisma.tenant.findUnique({
    where: { id: resolvedTenantId! },
    select: { name: true },
  });
  const brandName = brand?.name?.trim() || "AgroSphere";

  return (
    <ErrorBoundary>
      {themeCss && <style id="dashboard-theme-override" dangerouslySetInnerHTML={{ __html: themeCss }} />}
      {banner}
      <div className="flex min-h-screen bg-muted/40">
        <DashboardSidebar brandName={brandName} />
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <DashboardTopbar brandName={brandName} />
          {stripeBanner}
          {/* Module 12.2: global low-stock alert (renders nothing for roles without product access). */}
          <LowStockBanner />
          <main className="min-w-0 flex-1 overflow-x-auto p-4 sm:p-6 lg:p-8">{children}</main>
        </div>
      </div>
    </ErrorBoundary>
  );
}
