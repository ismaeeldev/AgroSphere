import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { InvoicesListClient } from "@/components/dashboard/invoices/InvoicesListClient";
import { getTenantTimezone } from "@/lib/tenant-timezone";

// Invoice register: every paid order's invoice in one place (the per-order PDF generator is unchanged). Page-level role
// re-check (same set as the order detail page); the API re-checks independently. No plan gate: invoices are every-plan.
export default async function InvoicesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/invoices"));

  try {
    await requireRole(session, ORDER_DETAIL_READ_ROLES);
  } catch (err) {
    await redirectForGuardError(err);
  }

  const timezone = await getTenantTimezone((await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "").catch(() => "UTC");
  return <InvoicesListClient timezone={timezone} />;
}
