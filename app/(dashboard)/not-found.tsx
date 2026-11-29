import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { getTenantPlanForNav } from "@/lib/audit/nav-plan";
import { DashboardNotFoundView } from "@/components/dashboard/layout/DashboardNotFoundView";

// Dashboard-scoped 404. Rendered INSIDE the dashboard shell (sidebar + topbar stay put) instead of the
// global full-screen 404 page, which would nest a second <main> and strand the user outside the app.
// Never echoes the requested URL. Links are role/plan aware (the same sections the sidebar shows).
export default async function DashboardNotFound() {
  let sections: ReturnType<typeof getVisibleNavSections> = [];
  try {
    const session = await auth();
    const plan = await getTenantPlanForNav(session?.user?.tenantId);
    sections = getVisibleNavSections(session?.user?.roles ?? [], plan);
  } catch {
    sections = [];
  }
  return <DashboardNotFoundView sections={sections} />;
}

export const metadata = { title: "Page not found | AgroSphere" };
