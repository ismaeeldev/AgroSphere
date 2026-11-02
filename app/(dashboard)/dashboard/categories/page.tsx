import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { CategoriesGridClient } from "@/components/dashboard/categories/CategoriesGridClient";

// Module 6.3 — per-page requireRole RE-CHECK, same pattern as /dashboard/staff (Module 6.1). The
// layout's own guardDashboardRoute call admits all Dashboard roles through to the shell; THIS
// page is a stricter subset (product_manager/tenant_owner/tenant_admin only) per SRS 3.4's role
// table — a finance_manager/order_manager session must be redirected server-side here, not just
// have the nav item hidden by 6.1's sidebar role-union logic.
export default async function CategoriesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  return <CategoriesGridClient />;
}
