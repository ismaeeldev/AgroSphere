import { cookies } from "next/headers";
import Link from "next/link";
import { ChevronsUpDown, LogOut, ShieldCheck, ShieldAlert } from "lucide-react";
import { AgroSphereIcon } from "@/components/brand/AgroSphereLogo";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { SidebarFrame } from "@/components/shell/sidebar-frame";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PlatformNavList } from "./PlatformNavList";
import { platformEnv, platformInitials } from "./platform-identity";
import { platformSignOut } from "./platform-signout";

// Super Admin control-centre sidebar (docs/SHELL-DESIGN-SYSTEM.md, concept B): light-only, platform palette, NO tenant
// branding. Blueprint-grid texture, platform badge + environment pill (same resolver as the sign-in console), grouped nav,
// near-black active state, a user card with role and MFA state (session.user.mfaEnabled, real). No health dot: there is no
// cheap existing health signal here, and a static "Operational" would be a fake status.
// Per 5.1's UI Reference, owner-only items are visibly disabled (not hidden) for platform_staff with a tooltip. The REAL
// security boundary is always server-side (each destination route's own guard). Collapsed state: cookie, read here.
export const PLATFORM_SIDEBAR_COOKIE = "agro_sa_sb";

export async function PlatformSidebar() {
  const session = await platformAuth();
  const isOwner = session?.user?.roles?.includes("platform_owner") ?? false;
  const collapsed = (await cookies()).get(PLATFORM_SIDEBAR_COOKIE)?.value === "1";
  const env = platformEnv();
  const name = session?.user?.name ?? "Platform User";
  const mfa = session?.user?.mfaEnabled === true;

  return (
    <SidebarFrame cookieName={PLATFORM_SIDEBAR_COOKIE} initialCollapsed={collapsed} variant="console" label="Platform">
      <div className="sh-head">
        <Link href="/super-admin" className="sh-ws">
          <span aria-hidden="true" className="sh-tile">
            <AgroSphereIcon size={28} />
          </span>
          <span className="sh-hide-rail min-w-0 flex-1">
            <span className="sh-name block">AgroSphere</span>
            <span className="sh-sub font-mono uppercase tracking-[0.14em] text-[0.625rem]">Platform console</span>
          </span>
        </Link>
      </div>
      <div className="sh-envrow">
        <span className="sh-env" data-tone={env.tone} title={`Environment: ${env.label}`}>
          <i aria-hidden="true" />
          <span className="sh-envtxt">{env.label}</span>
          <span className="sr-only">environment</span>
        </span>
      </div>

      <PlatformNavList isOwner={isOwner} />

      <div className="sh-foot">
        {session?.user && (
          <DropdownMenu>
            <DropdownMenuTrigger className="sh-user">
              <span aria-hidden="true" className="sh-avatar">
                {platformInitials(name)}
              </span>
              <span className="sh-hide-rail min-w-0 flex-1">
                <span className="sh-name block">{name}</span>
                <span className="sh-role">
                  <span className="sh-owner">{isOwner ? "Owner" : "Staff"}</span>
                  <span aria-hidden="true">·</span>
                  {mfa ? <ShieldCheck className="size-3 text-success-ink" aria-hidden="true" /> : <ShieldAlert className="size-3" aria-hidden="true" />}
                  <span>{mfa ? "MFA on" : "MFA off"}</span>
                </span>
              </span>
              <ChevronsUpDown className="sh-hide-rail size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
                  <span className="text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{session.user.email}</span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <form action={platformSignOut}>
                <DropdownMenuItem nativeButton render={<button type="submit" className="min-h-11 w-full cursor-pointer text-destructive focus:text-destructive" />}>
                  <LogOut className="size-4" />
                  Log out of Platform
                </DropdownMenuItem>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </SidebarFrame>
  );
}
