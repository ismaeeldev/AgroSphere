import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { ORDER_ROLES } from "@/lib/orders/route-guard";
import { OrdersListClient } from "@/components/dashboard/orders/OrdersListClient";

// Module 6.5 — per-page requireRole RE-CHECK (same pattern as /dashboard/products): the layout's
// shell guard admits every Dashboard role; Orders is order_manager/tenant_owner/tenant_admin only
// (SRS 3.1.1). The API routes re-check independently — this is not the only gate.
export default async function OrdersPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ORDER_ROLES);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  return <OrdersListClient />;
}
