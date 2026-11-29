import { LogOut } from "lucide-react";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { PlatformMobileNav } from "@/components/platform/layout/PlatformMobileNav";
import { PlatformBreadcrumb } from "@/components/platform/layout/PlatformBreadcrumb";
import { PlatformSearchButton } from "@/components/platform/layout/PlatformSearchButton";
import { SidebarToggle } from "@/components/shell/sidebar-frame";
import { UserMenu } from "@/components/shared/UserMenu";
import { NotificationsBell } from "./NotificationsBell";
import { loadNotificationFeed } from "@/lib/platform-notifications";
import { ThemeSwitch } from "@/components/dashboard/layout/ThemeSwitch";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { platformEnv, platformInitials } from "./platform-identity";
import { platformSignOut } from "./platform-signout";

// Console topbar: hairline, frosted, h-14. Left: mobile menu (below md), sidebar toggle (lg+), breadcrumb. Right: search with
// the Ctrl K hint, the platform host in mono, and (below md only) the account menu; at md+ the account, role and MFA state
// live in the sidebar user card.
export async function PlatformTopbar() {
  const session = await platformAuth();
  const isOwner = session?.user?.roles?.includes("platform_owner") ?? false;
  const env = platformEnv();
  const name = session?.user?.name ?? "Platform User";
  const feed = await loadNotificationFeed(isOwner);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background/85 px-3 backdrop-blur-xl sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-1.5">
        <PlatformMobileNav
          isOwner={isOwner}
          env={env}
          user={session?.user ? { name, email: session.user.email ?? "", initials: platformInitials(name), mfa: session.user.mfaEnabled === true } : undefined}
          signOut={
            session?.user ? (
              <form action={platformSignOut}>
                <button type="submit" className="sh-item min-h-11 w-full">
                  <LogOut className="sh-ico" aria-hidden="true" />
                  <span className="sh-label text-left">Log out of Platform</span>
                </button>
              </form>
            ) : null
          }
        />
        <SidebarToggle />
        <PlatformBreadcrumb />
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        <PlatformSearchButton />
        <span
          className="hidden h-9 items-center gap-1.5 rounded-lg border border-border/80 bg-card/60 px-2.5 font-mono text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground shadow-2xs sm:inline-flex"
          title={`Environment: ${env.label}`}
        >
          <span aria-hidden="true" className={`size-1.5 rounded-full ${env.tone === "danger" ? "bg-destructive" : env.tone === "warn" ? "bg-warning-ink" : "bg-success-ink"}`} />
          {env.label}
        </span>
        <NotificationsBell feed={feed} />
        <ThemeSwitch />
        <span className="hidden rounded-md bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground xl:inline">{process.env.PLATFORM_HOST ?? `admin.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`}</span>
        {session?.user && (
          <div className="md:hidden">
            <UserMenu userName={name} userEmail={session.user.email ?? ""}>
              <form action={platformSignOut}>
                <DropdownMenuItem nativeButton render={<button type="submit" className="min-h-11 w-full cursor-pointer text-destructive focus:text-destructive" />}>
                  <LogOut className="size-4" />
                  Log out of Platform
                </DropdownMenuItem>
              </form>
            </UserMenu>
          </div>
        )}
      </div>
      <span className="sr-only">
        {isOwner ? "Signed in as platform owner" : "Signed in as platform staff"} ({env.label})
      </span>
    </header>
  );
}
