import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { derivePaymentStatus } from "@/lib/orders/transitions";
import { buildOrderListWhere } from "@/lib/orders/list-filters";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { createManualOrder, manualOrderSchema, ManualOrderError } from "@/lib/orders/manual-order";
import { withErrorHandling } from "@/lib/with-error-handling";
import type { OrderStatus, Prisma } from "@prisma/client";
import { pageMeta, parseListParams } from "@/lib/dashboard-list-params";

const LIST_LIMIT = 500;
/** Sort whitelist for the paginated list (?sort=). */
const ORDER_SORTS = ["createdAt", "total", "customerName", "status"] as const;

function toOrderDto(o: {
  id: string;
  status: OrderStatus;
  total: unknown;
  refundedAmount: unknown;
  currency: string;
  createdAt: Date;
  stripePaymentIntentId: string | null;
  cancelledBy: Parameters<typeof derivePaymentStatus>[2];
  stockDecrementedAt: Date | null;
  customer: { name: string; email: string };
  items: { quantity: number }[];
}) {
  return {
    id: o.id,
    status: o.status,
    total: Number(o.total),
    refundedAmount: Number(o.refundedAmount),
    currency: o.currency,
    createdAt: o.createdAt.toISOString(),
    customerName: o.customer.name,
    customerEmail: o.customer.email,
    itemCount: o.items.reduce((sum, i) => sum + i.quantity, 0),
    paymentStatus: derivePaymentStatus(o.status, o.stripePaymentIntentId, o.cancelledBy, o.total, o.stockDecrementedAt !== null),
  };
}

// GET — /dashboard/orders' list. Filterable by status / date range / customer (SRS 3.5.2), over
// the (tenantId, status, createdAt) composite index. view=active (default) = non-terminal
// statuses, view=all = full history, view=oversold = the oversold banner's pre-filtered view.
// oversoldCount is computed independently of every filter, so the banner shows regardless.
async function GETImpl(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  // Module 12.2: the filter logic is shared with the CSV export (lib/orders/list-filters.ts).
  const filters = buildOrderListWhere(tenantId, req.nextUrl.searchParams, await getTenantTimezone(tenantId));
  if (!filters.ok) return apiError(400, "validation_error", filters.message);
  const where = filters.where;

  const select = {
    id: true,
    status: true,
    total: true,
    refundedAmount: true,
    currency: true,
    createdAt: true,
    stripePaymentIntentId: true,
    cancelledBy: true,
    stockDecrementedAt: true,
    customer: { select: { name: true, email: true } },
    items: { select: { quantity: true } },
  } as const;
  // Optional URL-driven pagination: ?page=&pageSize= (<=100) plus ?sort=createdAt|total|customerName|status&dir=. Oversold
  // orders stay pinned to the top across pages. Without page/pageSize the legacy response below is returned unchanged.
  const lp = parseListParams(req.nextUrl.searchParams, { defaultSort: "createdAt", defaultDir: "desc", sorts: ORDER_SORTS });
  if (lp.paginated) {
    const dir = lp.dir;
    const key = lp.sort ?? "createdAt";
    const primary: Prisma.OrderOrderByWithRelationInput =
      key === "total" ? { total: dir } : key === "status" ? { status: dir } : key === "customerName" ? { customer: { name: dir } } : { createdAt: dir };
    const orderBy: Prisma.OrderOrderByWithRelationInput[] = [primary, { id: "desc" }];
    // Independent reads each run in their own RLS-scoped tenant context, concurrently (one BEGIN+context round trip + one statement each), instead of
    // queueing 3 counts then 2 page reads on one connection. READ COMMITTED either way.
    const paged = await (async () => {
      const oversoldWhere: Prisma.OrderWhereInput = { AND: [where, { status: "payment_confirmed_oversold" }] };
      const [matching, oversoldInView, oversoldCount] = await Promise.all([
        withTenantContext(tenantId, (tx) => tx.order.count({ where })),
        withTenantContext(tenantId, (tx) => tx.order.count({ where: oversoldWhere })),
        withTenantContext(tenantId, (tx) => tx.order.count({ where: { tenantId, status: "payment_confirmed_oversold" } })),
      ]);
      // The 500-row cap of the legacy list stays the upper bound on what is reachable by paging.
      const total = Math.min(matching, LIST_LIMIT);
      const meta = pageMeta(total, lp.page, lp.pageSize);
      const skip = (meta.page - 1) * lp.pageSize;
      const pinnedAvail = Math.min(oversoldInView, total);
      const pinnedSkip = Math.min(skip, pinnedAvail);
      const pinnedTake = Math.max(0, Math.min(lp.pageSize, pinnedAvail - pinnedSkip));
      const restTake = Math.min(lp.pageSize - pinnedTake, Math.max(0, total - skip - pinnedTake));
      const [pinned, rest] = await Promise.all([
        pinnedTake > 0 ? withTenantContext(tenantId, (tx) => tx.order.findMany({ where: oversoldWhere, orderBy, skip: pinnedSkip, take: pinnedTake, select })) : Promise.resolve([]),
        restTake > 0
          ? withTenantContext(tenantId, (tx) => tx.order.findMany({
              where: { AND: [where, { status: { not: "payment_confirmed_oversold" } }] },
              orderBy,
              skip: Math.max(0, skip - pinnedAvail),
              take: restTake,
              select,
            }))
          : Promise.resolve([]),
      ]);
      return { orders: [...pinned, ...rest], oversoldCount, meta, total, truncated: matching > LIST_LIMIT };
    })();
    return NextResponse.json({
      orders: paged.orders.map(toOrderDto),
      oversoldCount: paged.oversoldCount,
      truncated: paged.truncated,
      page: paged.meta.page,
      pageSize: paged.meta.pageSize,
      total: paged.total,
      pageCount: paged.meta.pageCount,
    });
  }

  const { orders, oversoldCount } = await withTenantContext(tenantId, async (tx) => {
    const [base, oversoldRows, oversoldCount] = await Promise.all([
      tx.order.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: LIST_LIMIT, select }),
      // Spec 3.5.2: oversold orders are pinned to the top (honouring the same filters).
      tx.order.findMany({
        where: { AND: [where, { status: "payment_confirmed_oversold" }] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: LIST_LIMIT,
        select,
      }),
      tx.order.count({ where: { tenantId, status: "payment_confirmed_oversold" } }),
    ]);
    const pinnedIds = new Set(oversoldRows.map((o) => o.id));
    const orders = [...oversoldRows, ...base.filter((o) => !pinnedIds.has(o.id))].slice(0, LIST_LIMIT);
    return { orders, oversoldCount };
  });

  return NextResponse.json({
    orders: orders.map(toOrderDto),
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
    const field = issue?.path.join(".");
    const raw = issue?.message ?? "";
    // zod defaults ("Invalid input: expected string, received undefined") are not readable.
    const readable = /^(Invalid input|Required|Expected|Too (small|big))/i.test(raw) || !raw
      ? field ? `Please check the "${field}" field.` : "Invalid order data."
      : raw;
    return NextResponse.json(
      { error: "validation_error", message: readable, field, retryable: false },
      { status: 400 }
    );
  }

  try {
    const result = await createManualOrder({
      tenantId,
      input: parsed.data,
      idempotencyKey:
        req.headers.get("idempotency-key") ?? (typeof body?.idempotencyKey === "string" ? body.idempotencyKey : null),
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);
