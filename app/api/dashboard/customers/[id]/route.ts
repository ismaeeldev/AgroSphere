import { NextRequest, NextResponse } from "next/server";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { CUSTOMERS_PATH } from "@/lib/customers/shared";
import { getCustomer } from "@/lib/customers/queries";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { derivePaymentStatus } from "@/lib/orders/transitions";
import { withErrorHandling } from "@/lib/with-error-handling";

const ORDER_LIMIT = 200;

// GET - one customer's profile + order history (SRS 3.9.0a). Scoped to this tenant by RLS AND an explicit tenantId.
async function GETImpl(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardCustomersRoute(req, `${CUSTOMERS_PATH}/detail`);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  const customer = await getCustomer(guard.tenantId, id);
  if (!customer) return customerApiError(404, "not_found", "Customer not found.");
  const [orders, tenant] = await Promise.all([
    withTenantContext(guard.tenantId, (tx) =>
      tx.order.findMany({
        where: { tenantId: guard.tenantId, customerId: id },
        orderBy: { createdAt: "desc" },
        take: ORDER_LIMIT,
        select: {
          id: true,
          status: true,
          total: true,
          refundedAmount: true,
          currency: true,
          createdAt: true,
          stripePaymentIntentId: true,
          cancelledBy: true,
          stockDecrementedAt: true,
          items: { select: { quantity: true } },
        },
      })
    ),
    prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { plan: true, defaultCurrency: true } }),
  ]);
  return NextResponse.json(
    {
      customer,
      currency: tenant?.defaultCurrency ?? "USD",
      aiActivityUnlocked: tenant?.plan === "business",
      orders: orders.map((o) => ({
        id: o.id,
        status: o.status,
        total: Number(o.total),
        refundedAmount: Number(o.refundedAmount),
        currency: o.currency,
        createdAt: o.createdAt.toISOString(),
        itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
        paymentStatus: derivePaymentStatus(o.status, o.stripePaymentIntentId, o.cancelledBy, o.total, o.stockDecrementedAt !== null),
      })),
      ordersTruncated: orders.length === ORDER_LIMIT,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = withErrorHandling(GETImpl);
