import { Suspense } from "react";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { ChevronsUpDown, CircleHelp, CreditCard, ExternalLink, LifeBuoy, Lock, LogOut, UserRound } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { getTenantPlanForNav } from "@/lib/audit/nav-plan";
import { getLockedNavSections, planLabel } from "@/lib/dashboard-nav-locked";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RailTip, SidebarFrame } from "@/components/shell/sidebar-frame";
import { DashboardSidebarNav, SIDEBAR_GROUPS_COOKIE } from "./DashboardSidebarNav";
import { NAV_ICONS } from "./nav-icons";
import { type NavBadges } from "./nav-badges";
import { NavBadgesGate } from "./NavBadgesGate";
import { dashboardSignOut } from "./dashboard-signout";
import { brandMark, initialsOf, primaryRoleLabel } from "./shell-identity";

// Warm, tenant-branded workspace sidebar (docs/SHELL-DESIGN-SYSTEM.md, concept A). All filtering is the pure
// getVisibleNavSections() computed here, server-side, from the session roles + plan; the client DashboardSidebarNav only
// renders that list. A role-inapplicable section is OMITTED, never rendered disabled. Locked (higher-plan) sections come
// from getLockedNavSections and render in the nav `footer`. The collapsed state is read from a cookie so the very first
// byte already has the right width (no flash). No extra database query: session + plan + the shared notification counts.
export const SIDEBAR_COOKIE = "agro_sb";

export async function DashboardSidebar({ brandName = "AgroSphere", liveEditorAvailable = false }: { brandName?: string; liveEditorAvailable?: boolean }) {
  const session = await auth();
  const roles = session?.user?.roles ?? [];
  const plan = await getTenantPlanForNav(session?.user?.tenantId);
  const sections = getVisibleNavSections(roles, plan, { liveEditorAvailable });
  const locked = getLockedNavSections(roles, plan);
  const jar = await cookies();
  const collapsed = jar.get(SIDEBAR_COOKIE)?.value === "1";
  const initialClosed = decodeURIComponent(jar.get(SIDEBAR_GROUPS_COOKIE)?.value ?? "").split(",").filter(Boolean).slice(0, 12);
  const host = (await headers()).get("host") ?? "";
  const isOwner = roles.includes("tenant_owner");
  const canSetup = isOwner || roles.includes("tenant_admin");
  const userName = session?.user?.name ?? "Staff";
  const userEmail = session?.user?.email ?? "";
  const hasSupport = sections.some((s) => s.key === "support");
  const hasBilling = sections.some((s) => s.key === "billing");

  const footer =
    locked.length > 0 ? (
      <div role="group" aria-label="Features on higher plans" className="sh-group mt-3">
        <div className="sh-ghead">
          <div className="sh-glabel sh-hide-rail-strict">
            <span>On higher plans</span>
            {isOwner && (
              <Link href="/dashboard/billing" className="sh-upgrade">
                Upgrade
              </Link>
            )}
          </div>
          <span aria-hidden="true" className="sh-gdiv sh-rail-only" />
        </div>
        <ul className="flex flex-col gap-px">
          {locked.map((l) => {
            const Icon = NAV_ICONS[l.key];
            return (
              <li key={l.key}>
                <RailTip label={`${l.label} · ${planLabel(l.requiredPlan)} plan`} render={<Link href={l.href} className="sh-item sh-locked" />}>
                  <span className="relative inline-flex shrink-0">
                    <Icon className="sh-ico" aria-hidden="true" />
                    <Lock className="sh-lockbadge sh-rail-only" aria-hidden="true" />
                  </span>
                  <span className="sh-label sh-hide-rail">{l.label}</span>
                  <Lock className="sh-lockico sh-hide-rail" aria-hidden="true" />
                  <span className="sh-planchip sh-hide-rail">{planLabel(l.requiredPlan)}</span>
                  <span className="sr-only">(locked, needs the {planLabel(l.requiredPlan)} plan)</span>
                </RailTip>
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  const nav = (badges?: NavBadges) => <DashboardSidebarNav sections={sections} footer={footer} badges={badges} initialClosed={initialClosed} liveEditorUserId={sections.some((s) => s.key === "live-editor") ? (session?.user?.id ?? undefined) : undefined} />;

  return (
    <SidebarFrame cookieName={SIDEBAR_COOKIE} initialCollapsed={collapsed} variant="tenant" label="Workspace">
      <div className="sh-head">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`${brandName} ${planLabel(plan)} Workspace menu`} className="sh-ws">
            <span aria-hidden="true" className="sh-tile" data-initials={brandMark(brandName)} />
            <span className="sh-hide-rail min-w-0 flex-1">
              <span className="sh-name block">{brandName}</span>{" "}
              <span className="sh-sub">
                <span data-testid="plan-badge" title="Current plan" className="sh-chip">
                  {planLabel(plan)}
                </span>{" "}
                <span>Workspace</span>
              </span>
            </span>
            <ChevronsUpDown className="sh-hide-rail size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="w-64">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex flex-col gap-0.5">
                <span className="text-sm font-medium [overflow-wrap:anywhere]">{brandName}</span>
                <span className="font-mono text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{host}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<a href="/" target="_blank" rel="noopener noreferrer" />}>
              <ExternalLink className="size-4" />
              View storefront
            </DropdownMenuItem>
            {hasBilling && (
              <DropdownMenuItem render={<Link href="/dashboard/billing" />}>
                <CreditCard className="size-4" />
                Plan and billing
              </DropdownMenuItem>
            )}
            {canSetup && (
              <DropdownMenuItem render={<Link href="/dashboard/setup" />}>
                <CircleHelp className="size-4" />
                Setup guide
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Counts stream in: the nav is interactive immediately (same nav, no badges) and re-renders with the real numbers. */}
      <Suspense fallback={nav()}>
        <NavBadgesGate tenantId={session?.user?.tenantId ?? undefined} userId={session?.user?.id ?? undefined} roles={roles} plan={plan} render={nav} />
      </Suspense>

      <div className="sh-foot">
        {canSetup && (
          <RailTip label="Setup guide" render={<Link href="/dashboard/setup" aria-label="Setup Guide" className="sh-item" />}>
            <CircleHelp className="sh-ico" aria-hidden="true" />
            <span className="sh-label sh-hide-rail">Setup guide</span>
          </RailTip>
        )}
        {session?.user && (
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={`${userName} ${primaryRoleLabel(roles)} account menu`} className="sh-user">
              <span aria-hidden="true" className="sh-avatar" data-initials={initialsOf(userName)} />
              <span className="sh-hide-rail min-w-0 flex-1">
                <span className="sh-name block">{userName}</span>{" "}
                <span className="sh-role">{primaryRoleLabel(roles)}</span>
              </span>
              <ChevronsUpDown className="sh-hide-rail size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium [overflow-wrap:anywhere]">{userName}</span>
                  <span className="text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{userEmail}</span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem render={<Link href="/dashboard/account" />}>
                <UserRound className="size-4" />
                Account
              </DropdownMenuItem>
              {hasSupport && (
                <DropdownMenuItem render={<Link href="/dashboard/support" />}>
                  <LifeBuoy className="size-4" />
                  Contact AgroSphere
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <form action={dashboardSignOut}>
                <DropdownMenuItem nativeButton render={<button type="submit" className="w-full" />}>
                  <LogOut className="size-4" />
                  Log out
                </DropdownMenuItem>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </SidebarFrame>
  );
}

