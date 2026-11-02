import { NextRequest, NextResponse } from "next/server";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { parseCustomerFilters, CUSTOMERS_PATH } from "@/lib/customers/shared";
import { listCustomers } from "@/lib/customers/queries";
import { prisma } from "@/lib/prisma";

// GET - /dashboard/customers list (SRS 3.9.0). tenant_owner / tenant_admin only.
export async function GET(req: NextRequest) {
  const guard = await guardCustomersRoute(req, CUSTOMERS_PATH);
  if (!guard.ok) return guard.response;
  const parsed = parseCustomerFilters(req.nextUrl.searchParams);
  if (!parsed.ok) return customerApiError(400, "validation_error", parsed.message);
  const [result, tenant] = await Promise.all([
    listCustomers(guard.tenantId, parsed.filters, "list"),
    prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { subdomain: true, defaultCurrency: true } }),
  ]);
  return NextResponse.json(
    {
      customers: result.rows,
      truncated: result.truncated,
      totalCustomers: result.totalCustomers,
      currency: tenant?.defaultCurrency ?? "USD",
      // The tenant's LIVE storefront URL (same ROOT_DOMAIN convention as proxy.ts / lib/csrf.ts).
      storefrontUrl: tenant
        ? `${process.env.NODE_ENV === "production" ? "https" : "http"}://${tenant.subdomain}.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`
        : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
