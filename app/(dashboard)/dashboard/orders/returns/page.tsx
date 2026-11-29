import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ORDER_DETAIL_READ_ROLES, ORDER_ROLES } from "@/lib/orders/route-guard";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { ReturnsQueueClient } from "@/components/dashboard/orders/ReturnsQueueClient";

// SF2 (requirement added by decision): Orders > Returns. Same roles as Orders (order_manager, tenant_owner, tenant_admin); the API
// routes re-check independently.
export const metadata = { title: "Returns | AgroSphere" };

export default async function ReturnsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/orders/returns"));
  try {
    await requireRole(session, ORDER_DETAIL_READ_ROLES); // F-411: finance_manager can view; the approve/reject API stays ORDER_ROLES
  } catch (err) {
    await redirectForGuardError(err);
  }
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  const timezone = await getTenantTimezone(tenantId).catch(() => "UTC");
  const canAct = (session.user.roles ?? []).some((r: string) => (ORDER_ROLES as string[]).includes(r));
  return <ReturnsQueueClient timezone={timezone} canAct={canAct} />;
}
