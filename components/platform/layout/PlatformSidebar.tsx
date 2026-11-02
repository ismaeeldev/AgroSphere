import Link from "next/link";
import { headers } from "next/headers";
import {
  Building2,
  LineChart,
  LifeBuoy,
  ShieldAlert,
  CreditCard,
  Settings,
  ScrollText,
} from "lucide-react";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Building2;
  ownerOnly: boolean;
}

// Per 5.1's UI Reference access table. Billing/Settings/Audit are owner-only — visibly disabled
// (not hidden) for platform_staff, since a disabled item with a reason is better UX than a dead
// click that only 403s after navigation. The REAL security boundary is always server-side (each
// destination route's own guard call), this is a UX courtesy layered on top of that, never a
// substitute for it — see app/(platform)/super-admin/billing etc.'s own guardSuperAdminRoute call.
const NAV_ITEMS: NavItem[] = [
  { href: "/super-admin/tenants", label: "Tenants", icon: Building2, ownerOnly: false },
  { href: "/super-admin/analytics", label: "Analytics", icon: LineChart, ownerOnly: false },
  { href: "/super-admin/support", label: "Support", icon: LifeBuoy, ownerOnly: false },
  { href: "/super-admin/moderation", label: "Moderation", icon: ShieldAlert, ownerOnly: false },
  { href: "/super-admin/billing", label: "Billing", icon: CreditCard, ownerOnly: true },
  { href: "/super-admin/settings", label: "Settings", icon: Settings, ownerOnly: true },
  { href: "/super-admin/audit", label: "Audit", icon: ScrollText, ownerOnly: true },
];

export async function PlatformSidebar() {
  const session = await platformAuth();
  const pathname = (await headers()).get("x-pathname") ?? "";
  const isOwner = session?.user?.roles?.includes("platform_owner") ?? false;

  return (
    <aside className="hidden w-18 shrink-0 flex-col border-r border-slate-200/90 bg-white md:flex lg:w-68 select-none">
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 px-4 lg:px-6">
        <Link href="/super-admin" className="flex items-center gap-2.5 group">
          <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-md shadow-emerald-900/20 ring-1 ring-emerald-500/20 group-hover:scale-105 transition-transform duration-200">
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>
          <div className="hidden flex-col leading-none lg:flex">
            <span className="font-heading text-sm font-bold tracking-tight text-slate-900">
              AgroSphere
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
              Platform Admin
            </span>
          </div>
        </Link>
      </div>

      {/* Nav Items */}
      <nav className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-2.5 lg:p-4">
        <div className="hidden px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 lg:block">
          Core Management
        </div>

        {NAV_ITEMS.map((item) => {
          const disabled = item.ownerOnly && !isOwner;
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;

          const content = (
            <span
              className={cn(
                "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150",
                "focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 outline-none",
                disabled
                  ? "cursor-not-allowed opacity-40 text-slate-400"
                  : isActive
                    ? "bg-emerald-50/90 text-emerald-900 font-semibold shadow-xs ring-1 ring-emerald-200/80"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              )}
            >
              {isActive && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r-full bg-emerald-600" />
              )}
              <Icon
                className={cn(
                  "size-4.5 shrink-0 transition-transform duration-150 group-hover:scale-110",
                  isActive ? "text-emerald-700" : "text-slate-500 group-hover:text-slate-800",
                  disabled && "group-hover:scale-100"
                )}
              />
              <span className="hidden flex-1 truncate lg:inline">{item.label}</span>
              {item.ownerOnly && (
                <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 lg:inline">
                  Owner
                </span>
              )}
            </span>
          );

          if (disabled) {
            return (
              <Tooltip key={item.href}>
                <TooltipTrigger
                  render={
                    <span
                      role="link"
                      aria-disabled="true"
                      tabIndex={0}
                      className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 outline-none rounded-xl"
                    />
                  }
                >
                  {content}
                </TooltipTrigger>
                <TooltipContent>Restricted to Platform Owner</TooltipContent>
              </Tooltip>
            );
          }

          return (
            <Link key={item.href} href={item.href} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {content}
            </Link>
          );
        })}
      </nav>

      {/* Footer System Status Badge */}
      <div className="shrink-0 border-t border-slate-200/80 p-3 lg:p-4">
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50/90 p-2 lg:px-3 lg:py-2.5 border border-slate-200/60">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
          <div className="hidden flex-col leading-tight lg:flex">
            <span className="text-[11px] font-semibold text-slate-800">Production Node</span>
            <span className="text-[10px] text-slate-400">RLS Active · PostgreSQL</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
