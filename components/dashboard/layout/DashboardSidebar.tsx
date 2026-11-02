import Link from "next/link";
import { auth } from "@/lib/auth/tenant-auth";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { DashboardSidebarNav } from "./DashboardSidebarNav";

// Module 6.1 — mirrors Module 5.1's PlatformSidebar structural pattern (fixed left sidebar,
// icon-collapse below lg:) but differs in the one deliberate way documented in this module's UI
// Reference: a role-inapplicable section is OMITTED entirely here, never rendered disabled, since
// Dashboard nav visibility is a true per-role feature boundary, not an owner-vs-staff courtesy
// gate like 5.1's. All real filtering logic lives in lib/dashboard-nav.ts's pure
// getVisibleNavSections() — computed here, server-side, from the session's roles; the client
// DashboardSidebarNav only renders that list and tracks the active item via usePathname()
// (final-audit fix: the previous server-side x-pathname highlight went stale on every client-side
// navigation, because the layout that renders this sidebar is not re-rendered between pages).
function brandMark(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase() || "AS";
}

export async function DashboardSidebar({ brandName = "AgroSphere" }: { brandName?: string }) {
  const session = await auth();
  const roles = session?.user?.roles ?? [];
  const sections = getVisibleNavSections(roles);

  return (
    <aside className="hidden w-16 shrink-0 flex-col border-r bg-card md:flex lg:w-64">
      <div className="flex h-16 shrink-0 items-center border-b px-3 lg:px-5">
        <Link
          href="/dashboard"
          className="min-w-0 truncate rounded-sm text-sm font-bold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:text-base"
        >
          <span className="lg:hidden">{brandMark(brandName)}</span>
          <span className="hidden truncate lg:inline">{brandName}</span>
        </Link>
      </div>
      <DashboardSidebarNav sections={sections} />
      {/* Module 6.2 — small, de-emphasized "Setup Guide" link, always reachable regardless of
          dismissal state (this is a first-run aid, not a permanent primary nav item, per the UI
          Reference — hence it lives in the footer, visually distinct from the role-filtered
          sections above, rather than being added as its own NavSection). */}
      <div className="shrink-0 border-t p-2 lg:p-3">
        <Link
          href="/dashboard/setup"
          aria-label="Setup Guide"
          className="flex min-h-10 items-center justify-center rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:justify-start"
        >
          <span className="lg:hidden">?</span>
          <span className="hidden lg:inline">Setup Guide</span>
        </Link>
      </div>
    </aside>
  );
}
