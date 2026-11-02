import { LogOut } from "lucide-react";
import { auth as platformAuth, signOut } from "@/lib/auth/platform-auth";
import { UserMenu } from "@/components/shared/UserMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

export async function PlatformTopbar() {
  const session = await platformAuth();
  const isOwner = session?.user?.roles?.includes("platform_owner") ?? false;

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/90 bg-white/90 px-4 backdrop-blur-md lg:px-8">
      {/* Left Path Breadcrumb */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <span className="font-semibold text-slate-800">Platform Control</span>
          <span className="text-slate-300">/</span>
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200/60">
            {isOwner ? "Owner Mode" : "Staff Console"}
          </span>
        </div>
      </div>

      {/* Right Controls & Profile */}
      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-xs text-slate-500 sm:flex">
          <span className="size-2 rounded-full bg-emerald-500" />
          <span className="font-mono text-[11px] font-medium text-slate-700">admin.localhost</span>
        </div>

        {session?.user && (
          <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200/80">
            <UserMenu userName={session.user.name ?? "Platform User"} userEmail={session.user.email ?? ""}>
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/super-admin/login" });
                }}
              >
                <DropdownMenuItem
                  render={<button type="submit" className="w-full text-red-600 focus:text-red-700 cursor-pointer" />}
                >
                  <LogOut className="size-4" />
                  Log out of Platform
                </DropdownMenuItem>
              </form>
            </UserMenu>
          </div>
        )}
      </div>
    </header>
  );
}
