import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { ORDER_ROLES } from "@/lib/orders/route-guard";
import { ManualOrderForm } from "@/components/dashboard/orders/ManualOrderForm";

// Module 6.5 (SRS 3.5.1d) — manual order entry. Gated to order_manager/tenant_owner/tenant_admin
// ONLY — NOT product_manager, even though SRS 3.5.1d's prose names it: SRS 3.1.1's role table
// ("No Orders, no Finance") wins, per the documented SRS-correction decision in PROJECT-STATE.md.
// The POST route (app/api/dashboard/orders/route.ts) enforces the same set via guardDashboardRoute.
export default async function NewOrderPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ORDER_ROLES);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  return <ManualOrderForm />;
}
