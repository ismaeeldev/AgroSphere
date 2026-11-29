import { guardCustomersPage } from "@/lib/customers/page-guard";
import { CUSTOMERS_PATH } from "@/lib/customers/shared";
import { listQueryFor, prefetchList, toSearchParams } from "@/lib/dashboard/prefetch-list";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { CustomersListClient } from "@/components/dashboard/customers/CustomersListClient";

// Module 9.4 (SRS 3.9.0) - Customers list. tenant_owner / tenant_admin only (documented SRS-gap-fill).
export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenantId = await guardCustomersPage(CUSTOMERS_PATH);
  const timezone = await getTenantTimezone(tenantId).catch(() => "UTC");
  // Server-first first page (same route handler, same caps); the client skips its first fetch when the query matches.
  const initial = await prefetchList(
    "/api/dashboard/customers",
    listQueryFor(toSearchParams(await searchParams), { sorts: ["name", "email", "joinDate", "orderCount", "totalSpend", "lastOrderDate"] }, ["orderTier", "spendTier", "from", "to"]),
    () => import("@/app/api/dashboard/customers/route"),
  );
  return <CustomersListClient initial={initial} timezone={timezone} />;
}

export const metadata = { title: "Customers | AgroSphere" };
