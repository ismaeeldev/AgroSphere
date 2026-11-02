import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PlatformSidebar } from "@/components/platform/layout/PlatformSidebar";
import { PlatformTopbar } from "@/components/platform/layout/PlatformTopbar";
import { guardSuperAdminRoute, GuardError } from "@/lib/guards";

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
  const pathname = (await headers()).get("x-pathname") ?? "";
  const isMfaSetupPath = pathname.startsWith("/super-admin/mfa-setup");
  // /super-admin/login is not in 5.1's own spec (which assumes a login page already exists from
  // Module 3) but had to be built now as a hard blocker for testing this layout's guard at all —
  // it must be reachable by a fully unauthenticated visitor with NEITHER the guard NOR the
  // authenticated shell chrome (sidebar/topbar would be nonsensical on a login screen, and
  // guardSuperAdminRoute's own unauthenticated->redirect("/super-admin/login") would loop against
  // itself exactly like the MFA-setup case otherwise).
  const isLoginPath = pathname.startsWith("/super-admin/login");

  if (isLoginPath) {
    return <ErrorBoundary>{children}</ErrorBoundary>;
  }

  try {
    await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;

    if (err.type === "unauthenticated") redirect("/super-admin/login");
    if (err.type === "forbidden") redirect("/super-admin/403");
    if (err.type === "mfa_required") {
      // The MFA-setup page is reachable by a session that hasn't enrolled MFA yet — redirecting
      // it to itself would loop. Every OTHER route redirects normally. This early path-check
      // (not a special case inside the guard) is what makes the setup page its own escape hatch.
      if (!isMfaSetupPath) redirect(err.redirectTo ?? "/super-admin/mfa-setup");
    } else {
      throw err;
    }
  }

  return (
    <ErrorBoundary>
      <div className="flex h-screen overflow-hidden bg-background">
        <PlatformSidebar />
        <div className="flex flex-1 flex-col overflow-hidden">
          <PlatformTopbar />
          <main className="flex-1 overflow-y-auto p-6 lg:p-8">{children}</main>
        </div>
      </div>
    </ErrorBoundary>
  );
}
