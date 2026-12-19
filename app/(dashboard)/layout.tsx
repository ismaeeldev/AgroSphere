import "@/components/shell/shell.css";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ImpersonationBanner } from "@/components/dashboard/layout/ImpersonationBanner";
import { EDITOR_ACCESS_ROLES } from "@/lib/editor/access";
import { liveEditorAvailableForTenant } from "@/lib/editor/access-server";
import { DashboardSidebar } from "@/components/dashboard/layout/DashboardSidebar";
import { DashboardTopbar } from "@/components/dashboard/layout/DashboardTopbar";
import { DashboardBanners } from "@/components/dashboard/layout/DashboardBanners";
import { Suspense } from "react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { hashSessionToken } from "@/lib/auth/session-token";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardTenantFor } from "@/lib/guards/session-guard-data";
import { ORDER_FULFILLMENT_TRANSITION_PATH } from "@/lib/guards/reject-if-tenant-suspended";
import { getDashboardThemeCss } from "@/lib/theme/dashboard-theme";
import { DashboardBannerSlot } from "@/components/dashboard/layout/DashboardBannerSlot";
import { statusPageHref } from "@/lib/status-page";
import { rootDomain } from "@/lib/tenant-host";
import { DASH_THEME_SCRIPT } from "@/lib/dashboard/theme-pref";
import { SkipLink } from "@/components/shared/SkipLink";
import { RouteProgress } from "@/components/shared/RouteProgress";
import { DashboardSurfaceMarker } from "@/components/dashboard/layout/DashboardSurfaceMarker";
import { returnToWithSearch } from "@/lib/dashboard-login-redirect";
import { loadLegalGate } from "@/lib/legal-gate";
import { SessionExpiryGuard } from "@/components/dashboard/layout/SessionExpiryGuard";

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
// Staff roles the dashboard admits (kept in step with the guardDashboardRoute list below).
const DASHBOARD_ROLES = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];

// The tenant dashboard is private: never indexable. This also covers the in-shell not-found view, which is rendered with
// HTTP 200 because the segment loading boundary has already committed the response status when notFound() runs.
export const metadata = { robots: { index: false, follow: false } };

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
  // The dashboard only exists on a tenant host. proxy.ts sets x-tenant-id solely for a resolved tenant; on the root or
  // platform host the header is absent, so a request there gets a real 404 instead of a login form whose API calls can
  // never resolve a tenant (Module 14 flows audit).
  if (!requestHeaders.get("x-tenant-id")) notFound();
  // A staff member who is already signed in on THIS tenant has no business on the sign-in form: send them
  // to the dashboard instead of showing a login screen (customer sessions carry no staff role, so they
  // can still sign in as staff).
  // `?notice=` means they were JUST signed out on purpose (MFA enrolled/reset bumps sessionVersion, but the old cookie still resolves a user
  // here): showing the form with its explanation beats bouncing them via /dashboard, which would strip the notice.
  const justSignedOut = /[?&]notice=/.test(requestHeaders.get("x-search") ?? "");
  if (pathname.startsWith("/dashboard/login") && !justSignedOut) {
    const existing = await auth();
    const tid = requestHeaders.get("x-tenant-id");
    if (existing?.user && tid && existing.user.tenantId === tid && existing.user.roles?.some((r: string) => DASHBOARD_ROLES.includes(r))) {
      redirect("/dashboard");
    }
  }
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
      resolvedTenantId,
      undefined,
      undefined,
      undefined,
      // Path for the suspended/deleted exempt-path check: billing pages (and read-only order views) stay
      // reachable for the tenant's own owner; anything else is rejected as tenant_suspended/tenant_deleted.
      pathname.startsWith("/dashboard/billing")
        ? "/dashboard/billing"
        : pathname.startsWith("/dashboard/orders")
          ? ORDER_FULFILLMENT_TRANSITION_PATH
          : pathname
    );
  } catch (err) {
    if (err instanceof GuardError) {
      // Blocked tenant: the neutral page, NEVER /dashboard/login (it redirects signed-in staff back here = loop).
      if (err.type === "tenant_suspended" || err.type === "tenant_deleted") redirect("/tenant-suspended");
      // Keep the page they asked for so sign-in returns them there (validated again on the login page).
      if (err.type === "unauthenticated") {
        const back = pathname.startsWith("/dashboard/") && pathname.length > 11 ? `?returnTo=${encodeURIComponent(returnToWithSearch(pathname, requestHeaders.get("x-search")))}` : "";
        redirect(`/dashboard/login${back}`);
      }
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

  // Independent reads start together (perf: each is a database round trip; awaiting them one after another stacked the latency).
  // Tenant name/plan/Stripe flags were already read LIVE in this request's single session query (get_session_context): reuse them (no extra round trips).
  const gt = guardTenantFor(session, resolvedTenantId);
  const stripeStatePromise = session.user.roles.includes("tenant_owner") ? (gt ? Promise.resolve({ stripeOnboardingComplete: gt.stripeOnboardingComplete, stripeConnectAccountId: gt.stripeConnectAccountId, stripeDetailsSubmitted: gt.stripeDetailsSubmitted }) : prisma.tenant.findUnique({
    where: { id: resolvedTenantId! },
    select: { stripeOnboardingComplete: true, stripeConnectAccountId: true, stripeDetailsSubmitted: true },
  }).catch(() => null)) : null;
  const themeCssPromise = getDashboardThemeCss(resolvedTenantId!);
  const brandPromise = gt ? Promise.resolve({ name: gt.name, plan: gt.plan as never, isDemo: gt.isDemo }) : prisma.tenant.findUnique({ where: { id: resolvedTenantId! }, select: { name: true, plan: true, isDemo: true } });

  let banner: React.ReactNode = null;
  if (session.user.isImpersonation && session.user.impersonationTenantId) {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(tenantSessionCookie.name)?.value;
    const [sessionRow, tenant] = await Promise.all([
      sessionToken ? prisma.session.findUnique({ where: { sessionToken: hashSessionToken(sessionToken) }, select: { expires: true } }) : null,
      prisma.tenant.findUnique({ where: { id: session.user.impersonationTenantId }, select: { name: true } }),
    ]);
    if (sessionRow && tenant) {
      const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
      const adminHost = process.env.PLATFORM_HOST ?? `admin.${rootDomain}`;
      const adminUrl = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${adminHost}/super-admin/tenants`;
      banner = <ImpersonationBanner tenantName={tenant.name} expiresAt={sessionRow.expires.toISOString()} adminUrl={adminUrl} />;
    }
  }

  // Module 8.1 — Stripe onboarding gate, tenant_owner only (a non-owner can't act on it). Skipped on
  // the Stripe return page itself, which re-checks Stripe and syncs the flag during its own render
  // (this layout reads the flag before that sync, so showing it there could flash stale).
  let stripeProps: { hasAccount: boolean; detailsSubmitted: boolean } | null = null;
  if (
    session.user.roles.includes("tenant_owner") &&
    !session.user.isImpersonation &&
    !pathname.startsWith("/dashboard/billing/stripe/return") &&
    pathname !== "/dashboard/billing" // the Billing page shows the same prompt itself
  ) {
    const stripeState = await stripeStatePromise;
    if (stripeState && !stripeState.stripeOnboardingComplete) {
      stripeProps = { hasAccount: stripeState.stripeConnectAccountId !== null, detailsSubmitted: stripeState.stripeDetailsSubmitted };
    }
  }

  // Module 9.7: Dashboard theme injection (mirrors 9.6 step 2a). Only here: Super Admin never reads it.
  const [themeCss, brand] = await Promise.all([themeCssPromise, brandPromise]);
  // Module 13.3: platform announcements for THIS tenant's resolved plan (never a client value); a failure must not break the shell.
  // F-124 / F-619: the OWNER must accept the current Terms / Privacy / DPA. After the grace period the dashboard is blocked until they do (the demo tenant,
  // impersonating operators and non-owners are exempt; a failure to read the state never locks anyone out).
  let legalNotice: { id: string; title: string; body: string; severity: "warning"; dismissible: false } | null = null;
  if (session.user.roles.includes("tenant_owner") && !session.user.isImpersonation && !brand?.isDemo && !pathname.startsWith("/dashboard/accept-terms")) {
    const legal = await loadLegalGate(resolvedTenantId!).catch(() => null);
    if (legal?.blocking) redirect("/dashboard/accept-terms");
    // The grace period is useless if nobody is told: show a notice on every page until the owner accepts (the notice links to the accept page).
    if (legal?.needsAcceptance) legalNotice = { id: "legal-update", title: "Our terms have been updated.", body: "Please review and accept them at /dashboard/accept-terms; after the grace period the dashboard will ask first.", severity: "warning", dismissible: false };
  }
  // E1: computed ONCE here (env kill switch, Tenant.liveEditorDisabled, tier flag) and passed down as a boolean; only roles that can use the editor pay for the lookup.
  const liveEditorAvailable = session.user.roles.some((r) => EDITOR_ACCESS_ROLES.includes(r)) ? await liveEditorAvailableForTenant(resolvedTenantId!) : false;
  const brandName = brand?.name?.trim() || "AgroSphere";
  const demoHref = brand?.isDemo ? `${process.env.NEXT_PUBLIC_MARKETING_URL || `${process.env.NODE_ENV === "production" ? "https" : "http"}://${rootDomain()}`}/get-started` : null;

  return (
    <>
      {themeCss && <style id="dashboard-theme-override" nonce={requestHeaders.get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: themeCss }} />}
      {banner}
      {banner && (
        <>
          {/* The banner is fixed (z-100): reserve its height (--imp-banner-h, measured by the banner) and push the sticky chrome below it. */}
          <style nonce={requestHeaders.get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: "#imp-banner-spacer{height:var(--imp-banner-h,2.75rem)}header.sticky,aside.sticky{top:var(--imp-banner-h,2.75rem)!important}aside.sticky{height:calc(100vh - var(--imp-banner-h,2.75rem))!important}[data-sonner-toaster]{top:var(--imp-banner-h,2.75rem)!important}" }} />
          <div id="imp-banner-spacer" aria-hidden="true" />
        </>
      )}
      {/* Pre-paint colour scheme (cookie dash-theme): sets class dark on <html> before first paint, so no flash. Dashboard-only. */}
      <script nonce={requestHeaders.get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: DASH_THEME_SCRIPT }} />
      <SessionExpiryGuard />
      <SkipLink />
      <RouteProgress />
      <DashboardSurfaceMarker />
      <div className="flex min-h-screen bg-muted/30">
        <DashboardSidebar brandName={brandName} liveEditorAvailable={liveEditorAvailable} />
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <DashboardTopbar brandName={brandName} liveEditorAvailable={liveEditorAvailable} />
          {/* Module 13.3: the ONE shared banner slot - platform announcements + Module 12.2 low-stock alert, most severe first. */}
          <Suspense fallback={<DashboardBannerSlot announcements={[]} canDismiss={false} statusUrl={statusPageHref()} stripe={stripeProps} demoHref={demoHref} />}>
            <DashboardBanners legalNotice={legalNotice} tenantId={resolvedTenantId!} userId={session.user.id!} plan={brand?.plan ?? null} canDismiss={!session.user.isImpersonation} stripe={stripeProps} demoHref={demoHref} />
          </Suspense>
          <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:px-8 lg:py-7 [&_[data-slot=card]]:shadow-xs [&_[data-slot=select-trigger][data-size=default]]:h-9 [&_[data-slot=button].bg-primary]:border-primary-ink/30"><ErrorBoundary>{children}</ErrorBoundary></main>
        </div>
      </div>
    </>
  );
}
