import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { OrderDetailClient } from "@/components/dashboard/orders/OrderDetailClient";
import { getTenantTimezone } from "@/lib/tenant-timezone";

interface OrderDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function OrderDetailPage({ params }: OrderDetailPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl(`/dashboard/orders/${(await params).id}`));

  try {
    await requireRole(session, ORDER_DETAIL_READ_ROLES);
  } catch (err) {
    await redirectForGuardError(err);
  }

  const { id } = await params;
  const timezone = await getTenantTimezone((await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "").catch(() => "UTC");
  return <OrderDetailClient orderId={id} timezone={timezone} />;
}
