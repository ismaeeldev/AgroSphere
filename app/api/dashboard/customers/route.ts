import { NextRequest, NextResponse } from "next/server";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { parseCustomerFilters, CUSTOMERS_PATH } from "@/lib/customers/shared";
import { CUSTOMER_SORTS, listCustomers, listCustomersPage, type CustomerSort } from "@/lib/customers/queries";
import { parseListParams } from "@/lib/dashboard-list-params";
import { prisma } from "@/lib/prisma";
import { withErrorHandling } from "@/lib/with-error-handling";
import { schemeFor } from "@/lib/tenant-host";
import { getTenantTimezone } from "@/lib/tenant-timezone";

// GET - /dashboard/customers list (SRS 3.9.0). tenant_owner / tenant_admin only.
async function GETImpl(req: NextRequest) {
  const guard = await guardCustomersRoute(req, CUSTOMERS_PATH);
  if (!guard.ok) return guard.response;
  const parsed = parseCustomerFilters(req.nextUrl.searchParams, await getTenantTimezone(guard.tenantId));
  if (!parsed.ok) return customerApiError(400, "validation_error", parsed.message);
  // Optional URL-driven pagination (?page=&pageSize=<=100&sort=&dir=); without page/pageSize the legacy response is unchanged.
  const lp = parseListParams(req.nextUrl.searchParams, { sorts: CUSTOMER_SORTS });
  const [result, tenant] = await Promise.all([
    lp.paginated
      ? listCustomersPage(guard.tenantId, parsed.filters, { page: lp.page, pageSize: lp.pageSize, sort: lp.sort as CustomerSort | null, dir: lp.dir })
      : listCustomers(guard.tenantId, parsed.filters, "list"),
    prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { subdomain: true, defaultCurrency: true } }),
  ]);
  return NextResponse.json(
    {
      customers: result.rows,
      truncated: result.truncated,
      totalCustomers: result.totalCustomers,
      ...("pageCount" in result ? (() => { const r = result as unknown as { page: number; total: number; pageCount: number }; return { page: r.page, pageSize: lp.pageSize, total: r.total, pageCount: r.pageCount }; })() : {}),
      currency: tenant?.defaultCurrency ?? "USD",
      // The tenant's LIVE storefront URL (same ROOT_DOMAIN convention as proxy.ts / lib/csrf.ts).
      storefrontUrl: tenant
        ? `${schemeFor()}://${tenant.subdomain}.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`
        : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = withErrorHandling(GETImpl);
