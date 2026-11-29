import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { CategoriesGridClient } from "@/components/dashboard/categories/CategoriesGridClient";

// Module 6.3 — per-page requireRole RE-CHECK, same pattern as /dashboard/staff (Module 6.1). The
// layout's own guardDashboardRoute call admits all Dashboard roles through to the shell; THIS
// page is a stricter subset (product_manager/tenant_owner/tenant_admin only) per SRS 3.4's role
// table — a finance_manager/order_manager session must be redirected server-side here, not just
// have the nav item hidden by 6.1's sidebar role-union logic.
export default async function CategoriesPage() {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    await redirectForGuardError(err);
  }

  return <CategoriesGridClient />;
}
