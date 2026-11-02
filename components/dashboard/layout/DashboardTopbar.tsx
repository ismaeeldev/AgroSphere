import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut, UserRound } from "lucide-react";
import { auth, signOut } from "@/lib/auth/tenant-auth";
import { UserMenu } from "@/components/shared/UserMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DashboardMobileNav } from "@/components/dashboard/layout/DashboardMobileNav";
import { getVisibleNavSections } from "@/lib/dashboard-nav";

// Mirrors Module 5.1's PlatformTopbar structurally (h-16, border-b) — Module 6.1's shell shares
// the same topbar contract, per the UI Reference.
//
// Module 6.1 UI audit fix — the mobile hamburger trigger lives here, not in DashboardSidebar,
// since DashboardSidebar is `hidden` entirely below `md:` (no DOM presence to anchor a trigger
// to) while DashboardTopbar is always visible at every breakpoint. See DashboardMobileNav.tsx for
// the drawer itself and the full explanation of the bug this fixes (confirmed via live Playwright
// screenshot at 390px: no sidebar AND no way to open one).
//
// Final-audit fixes: (1) the UserMenu wrapper is `ml-auto` — at md+ the hamburger is display:none
// and so not a flex item, which left `justify-between` with a single child and pinned the avatar
// to the LEFT edge of the topbar (confirmed live at 1440px: avatar at x=280 of a 1184px bar).
// (2) "Account" menu item — /dashboard/account (SRS 3.1.3a, every role's self-service profile and
// the owner's MFA enrollment target) had NO link anywhere in the shell; it was reachable only by
// typing the URL, and is not a role-filtered nav section by design.
export async function DashboardTopbar({ brandName = "AgroSphere" }: { brandName?: string }) {
  const session = await auth();
  const roles = session?.user?.roles ?? [];
  const sections = getVisibleNavSections(roles);

  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b bg-card px-4 lg:px-6">
      <DashboardMobileNav sections={sections} brandName={brandName} />
      <p className="min-w-0 truncate text-sm font-semibold tracking-tight lg:hidden">{brandName}</p>
      {session?.user && (
        <div className="ml-auto">
          <UserMenu userName={session.user.name ?? "Staff"} userEmail={session.user.email ?? ""}>
            <DropdownMenuItem render={<Link href="/dashboard/account" />}>
              <UserRound className="size-4" />
              Account
            </DropdownMenuItem>
            <form
              action={async () => {
                "use server";
                // redirect:false + a relative Next redirect — NextAuth resolves a relative
                // redirectTo against NEXTAUTH_URL (the ROOT domain), which bounced staff off
                // their tenant subdomain to http://{root}/dashboard/login (found in Module 7.1
                // Pass III; same root cause as app/(storefront)/actions.ts's customerLogout).
                await signOut({ redirect: false });
                redirect("/dashboard/login");
              }}
            >
              <DropdownMenuItem render={<button type="submit" className="w-full" />}>
                <LogOut className="size-4" />
                Log out
              </DropdownMenuItem>
            </form>
          </UserMenu>
        </div>
      )}
    </header>
  );
}
