import Link from "next/link";
import { headers } from "next/headers";
import { Bell, LifeBuoy, LogOut, UserRound } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { UserMenu } from "@/components/shared/UserMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DashboardMobileNav } from "@/components/dashboard/layout/DashboardMobileNav";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { getTenantPlanForNav } from "@/lib/audit/nav-plan";
import { getLockedNavSections, planLabel } from "@/lib/dashboard-nav-locked";
import { DashboardBreadcrumb } from "@/components/dashboard/layout/DashboardBreadcrumb";
import { Suspense } from "react";
import { DashboardNotifications } from "@/components/dashboard/layout/DashboardNotifications";
import { DashboardSearchButton } from "@/components/dashboard/layout/DashboardSearchButton";
import { SidebarToggle } from "@/components/shell/sidebar-frame";
import { ThemeSwitch } from "./ThemeSwitch";
import { NavBadgesGate } from "./NavBadgesGate";
import { dashboardSignOut } from "./dashboard-signout";
import { brandMark, initialsOf, primaryRoleLabel } from "./shell-identity";
import type { NavBadges } from "./nav-badges";

// Topbar of the Dashboard shell (docs/SHELL-DESIGN-SYSTEM.md): frosted, hairline border, h-14. Left: mobile menu (below md),
// sidebar toggle (lg+), breadcrumb. Right: search with the Ctrl K hint, notifications, help, and (below md only) the
// account menu; at md+ the account lives in the sidebar user card.
//
// The hamburger trigger lives here, not in DashboardSidebar, since the sidebar is `hidden` below md (no DOM presence to
// anchor a trigger to) while this bar is always visible. "Account" (/dashboard/account, SRS 3.1.3a) has a link in the user
// menus (it is not a role-filtered nav section by design). The sign-out server action is shared: dashboard-signout.ts.
export async function DashboardTopbar({ brandName = "AgroSphere", liveEditorAvailable = false }: { brandName?: string; liveEditorAvailable?: boolean }) {
  const session = await auth();
  const roles = session?.user?.roles ?? [];
  const plan = await getTenantPlanForNav(session?.user?.tenantId);
  const sections = getVisibleNavSections(roles, plan, { liveEditorAvailable });
  const locked = getLockedNavSections(roles, plan);
  const host = (await headers()).get("host") ?? "";
  const userName = session?.user?.name ?? "Staff";

  const drawer = (badges?: NavBadges) => (
    <DashboardMobileNav
      sections={sections}
      liveEditorUserId={sections.some((s) => s.key === "live-editor") ? (session?.user?.id ?? undefined) : undefined}
      brandName={brandName}
      brandMark={brandMark(brandName)}
      planName={planLabel(plan)}
      host={host}
      badges={badges}
      showSetupGuide={roles.includes("tenant_owner") || roles.includes("tenant_admin")}
      locked={locked.map((l) => ({ key: l.key, label: l.label, href: l.href, planName: planLabel(l.requiredPlan) }))}
      user={session?.user ? { name: userName, email: session.user.email ?? "", role: primaryRoleLabel(roles), initials: initialsOf(userName) } : undefined}
      signOut={
        session?.user ? (
          <form action={dashboardSignOut}>
            <button type="submit" className="sh-item min-h-11 w-full">
              <LogOut className="sh-ico" aria-hidden="true" />
              <span className="sh-label text-start">Log out</span>
            </button>
          </form>
        ) : null
      }
    />
  );

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/70 bg-background/85 px-3 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 sm:px-4 lg:px-6">
      <Suspense fallback={drawer()}>
        <NavBadgesGate tenantId={session?.user?.tenantId ?? undefined} userId={session?.user?.id ?? undefined} roles={roles} plan={plan} render={drawer} />
      </Suspense>
      <SidebarToggle />
      <p className="min-w-0 truncate text-sm font-semibold tracking-tight md:hidden">{brandName}</p>
      <DashboardBreadcrumb sections={sections} />
      {session?.user && (
        <div className="ms-auto flex items-center gap-1 sm:gap-1.5">
          <DashboardSearchButton sections={sections} />
          {session.user.tenantId && session.user.id && (
            <Suspense fallback={<span aria-hidden="true" className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground/60 md:size-9"><Bell className="size-[18px]" /></span>}>
              <DashboardNotifications tenantId={session.user.tenantId} userId={session.user.id} roles={roles} plan={plan} />
            </Suspense>
          )}
          {sections.some((x) => x.key === "support") && (
            <Link
              href="/dashboard/support"
              aria-label="Contact AgroSphere support"
              className="hidden size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none sm:inline-flex md:size-9"
            >
              <LifeBuoy className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          )}
          <ThemeSwitch />
          <div className="md:hidden">
            <UserMenu userName={userName} userEmail={session.user.email ?? ""}>
              <DropdownMenuItem render={<Link href="/dashboard/account" />}>
                <UserRound className="size-4" />
                Account
              </DropdownMenuItem>
              <form action={dashboardSignOut}>
                <DropdownMenuItem nativeButton render={<button type="submit" className="w-full" />}>
                  <LogOut className="size-4" />
                  Log out
                </DropdownMenuItem>
              </form>
            </UserMenu>
          </div>
        </div>
      )}
    </header>
  );
}
