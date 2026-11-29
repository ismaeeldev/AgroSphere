import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ORDER_ROLES } from "@/lib/orders/route-guard";
import { OrdersListClient } from "@/components/dashboard/orders/OrdersListClient";
import { ORDER_STATUS_LABELS } from "@/lib/orders/transitions";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { listQueryFor, prefetchList, toSearchParams } from "@/lib/dashboard/prefetch-list";

const ALL_ORDER_STATUSES = Object.keys(ORDER_STATUS_LABELS);

// Module 6.5 — per-page requireRole RE-CHECK (same pattern as /dashboard/products): the layout's
// shell guard admits every Dashboard role; Orders is order_manager/tenant_owner/tenant_admin only
// (SRS 3.1.1). The API routes re-check independently — this is not the only gate.
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/orders"));

  try {
    await requireRole(session, ORDER_ROLES);
  } catch (err) {
    await redirectForGuardError(err);
  }

  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  const sp = toSearchParams(await searchParams);
  // Server-first first page (same route handler, same caps); the client skips its first fetch when the query matches.
  const [timezone, initial] = await Promise.all([
    getTenantTimezone(tenantId).catch(() => "UTC"),
    prefetchList(
      "/api/dashboard/orders",
      listQueryFor(sp, { sorts: ["createdAt", "total", "customerName", "status"], statuses: ALL_ORDER_STATUSES }, ["view", "from", "to"]),
      () => import("@/app/api/dashboard/orders/route"),
    ),
  ]);
  return <OrdersListClient timezone={timezone} initial={initial} />;
}
