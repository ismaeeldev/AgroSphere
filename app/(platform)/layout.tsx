import "@/components/shell/shell.css";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PlatformSidebar } from "@/components/platform/layout/PlatformSidebar";
import { PlatformTopbar } from "@/components/platform/layout/PlatformTopbar";
import { guardSuperAdminRoute, GuardError } from "@/lib/guards";
import { StepUpHost } from "@/components/platform/step-up";
import { PlatformSessionExpiryGuard } from "@/components/platform/layout/PlatformSessionExpiryGuard";
import { SkipLink } from "@/components/shared/SkipLink";
import { PlatformThemeBoot } from "@/components/platform/layout/PlatformThemeBoot";
import { PageTransition } from "@/components/platform/layout/PageTransition";
import { DASH_THEME_SCRIPT } from "@/lib/dashboard/theme-pref";
import { platformLoginUrl, platformMfaSetupUrl } from "@/lib/post-login-redirect";

// D-001: the console must never be indexed (robots.txt Disallow alone does not stop indexing of linked URLs).
export const metadata = { robots: { index: false, follow: false } };

// SRS 5.1.2's guard-pipeline table reduces /super-admin/* to session -> role -> MFA, in that
// order — no tenant-match or plan-tier dimension (no tenant context exists here at all) and no
// email-verification (platform accounts are invited, never self-registered, so there is nothing
// to verify). guardSuperAdminRoute (lib/guards/index.ts, Module 3.3) already composes exactly
// this reduced pipeline behind one GuardError contract — this layout translates that contract to
// redirects, it does not re-derive the session/role/MFA checks itself.
export default async function PlatformLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // x-pathname is set by proxy.ts's platform-host branch (Module 5.1 addition) — the only
  // reliable way for a Server Component layout to know its own request path, since headers()
  // has no built-in pathname accessor.
  const requestHeaders = await headers();
  const pathname = requestHeaders.get("x-pathname") ?? "";
  // The console exists only on the platform host (no tenant context). x-tenant-id is set by proxy.ts only for a resolved
  // tenant host, so a /super-admin request carrying it is a tenant-host request: 404 rather than serve a platform login there.
  if (requestHeaders.get("x-tenant-id")) notFound();
  const isMfaSetupPath =pathname.startsWith("/super-admin/mfa-setup");
  // /super-admin/login is not in 5.1's own spec (which assumes a login page already exists from
  // Module 3) but had to be built now as a hard blocker for testing this layout's guard at all —
  // it must be reachable by a fully unauthenticated visitor with NEITHER the guard NOR the
  // authenticated shell chrome (sidebar/topbar would be nonsensical on a login screen, and
  // guardSuperAdminRoute's own unauthenticated->redirect("/super-admin/login") would loop against
  // itself exactly like the MFA-setup case otherwise).
  // reset-password is token-authorised too (emailed link, no session yet).
  const isLoginPath = pathname.startsWith("/super-admin/login") || pathname.startsWith("/super-admin/accept-invite") || pathname.startsWith("/super-admin/reset-password") || pathname.startsWith("/super-admin/forgot-password"); // 13.3: invite acceptance is token-authorised, no session yet

  if (isLoginPath) {
    return <ErrorBoundary>{children}</ErrorBoundary>;
  }

  try {
    await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;

    // Keep the console page they asked for (validated, console-only) so sign-in returns them there.
    if (err.type === "unauthenticated") redirect(platformLoginUrl(pathname));
    if (err.type === "forbidden") {
      // The 403 page is its own landing: redirecting it to itself would loop (ERR_TOO_MANY_REDIRECTS), the same
      // reason the dashboard layout exempts /dashboard/403. Render it bare (no console chrome for a non-platform session).
      if (pathname.startsWith("/super-admin/403")) return <ErrorBoundary>{children}</ErrorBoundary>;
      redirect("/super-admin/403");
    }
    if (err.type === "mfa_required") {
      // The MFA-setup page is reachable by a session that hasn't enrolled MFA yet — redirecting
      // it to itself would loop. Every OTHER route redirects normally. This early path-check
      // (not a special case inside the guard) is what makes the setup page its own escape hatch.
      if (!isMfaSetupPath) redirect(platformMfaSetupUrl(err.redirectTo, pathname));
    } else {
      throw err;
    }
  }

  // The MFA setup screen is a focused, full-screen security step (its page brings its own console frame), not a console page: no sidebar/topbar.
  // The 403 page likewise brings its own console frame; the guard above has already run for it.
  if (isMfaSetupPath || pathname.startsWith("/super-admin/403")) return <ErrorBoundary>{children}</ErrorBoundary>;

  return (
    <>
      <SkipLink />
      <StepUpHost />
      <script nonce={requestHeaders.get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: DASH_THEME_SCRIPT }} />
      <PlatformThemeBoot />
      <PlatformSessionExpiryGuard />
      <div className="relative flex h-dvh overflow-hidden bg-background">
        <PlatformSidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <PlatformTopbar />
          <main id="main-content" tabIndex={-1} className="relative flex-1 overflow-y-auto p-4 outline-none will-change-scroll sm:p-6 lg:p-8 [overflow-anchor:none]"><ErrorBoundary><PageTransition>{children}</PageTransition></ErrorBoundary></main>
        </div>
      </div>
    </>
  );
}
