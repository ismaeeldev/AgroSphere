import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { derivePaymentStatus } from "@/lib/orders/transitions";
import { buildOrderListWhere } from "@/lib/orders/list-filters";
import { createManualOrder, manualOrderSchema, ManualOrderError } from "@/lib/orders/manual-order";

const LIST_LIMIT = 500;

// GET — /dashboard/orders' list. Filterable by status / date range / customer (SRS 3.5.2), over
// the (tenantId, status, createdAt) composite index. view=active (default) = non-terminal
// statuses, view=all = full history, view=oversold = the oversold banner's pre-filtered view.
// oversoldCount is computed independently of every filter, so the banner shows regardless.
export async function GET(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  // Module 12.2: the filter logic is shared with the CSV export (lib/orders/list-filters.ts).
  const filters = buildOrderListWhere(tenantId, req.nextUrl.searchParams);
  if (!filters.ok) return apiError(400, "validation_error", filters.message);
  const where = filters.where;

  const { orders, oversoldCount } = await withTenantContext(tenantId, async (tx) => {
    const [orders, oversoldCount] = await Promise.all([
      tx.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: LIST_LIMIT,
        select: {
          id: true,
          status: true,
          total: true,
          refundedAmount: true,
          currency: true,
          createdAt: true,
          stripePaymentIntentId: true,
          cancelledBy: true,
          customer: { select: { name: true, email: true } },
          items: { select: { quantity: true } },
        },
      }),
      tx.order.count({ where: { tenantId, status: "payment_confirmed_oversold" } }),
    ]);
    return { orders, oversoldCount };
  });

  return NextResponse.json({
    orders: orders.map((o) => ({
      id: o.id,
      status: o.status,
      total: Number(o.total),
      refundedAmount: Number(o.refundedAmount),
      currency: o.currency,
      createdAt: o.createdAt.toISOString(),
      customerName: o.customer.name,
      customerEmail: o.customer.email,
      itemCount: o.items.reduce((sum, i) => sum + i.quantity, 0),
      paymentStatus: derivePaymentStatus(o.status, o.stripePaymentIntentId, o.cancelledBy),
    })),
    oversoldCount,
    truncated: orders.length === LIST_LIMIT,
  });
}

// POST — manual order entry (SRS 3.5.1d), /dashboard/orders/new. Same ORDER_ROLES gate — NOT
// product_manager (documented SRS-correction, see lib/orders/route-guard.ts).
async function postHandler(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/new");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  const body = await req.json().catch(() => null);
  const parsed = manualOrderSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: "validation_error",
        message: issue?.message ?? "Invalid order data.",
        field: issue?.path.join("."),
        retryable: false,
      },
      { status: 400 }
    );
  }

  try {
    const result = await createManualOrder({
      tenantId,
      input: parsed.data,
      actor: { id: actor.id, nameSnapshot: actor.nameSnapshot },
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof ManualOrderError) return apiError(err.status, err.code, err.message);
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2002") {
      return apiError(409, "customer_exists", "A customer with this email already exists — select them instead.");
    }
    throw err;
  }
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);
