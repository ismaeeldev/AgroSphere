import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardSubscribersRoute } from "@/lib/newsletter/route-guard";
import { SUBSCRIBERS_PATH, SUBSCRIBER_STATUS_FILTERS, type SubscriberDTO } from "@/lib/newsletter/shared";
import { parseListParams, pageMeta, likeLiteral } from "@/lib/dashboard-list-params";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?status=all|confirmed|pending|unsubscribed &page= &pageSize= &q= - this tenant's newsletter subscribers, newest first,
// plus per-status counts. Never returns tokens or the IP hash.
async function GETImpl(req: NextRequest) {
  const guard = await guardSubscribersRoute(req, SUBSCRIBERS_PATH);
  if (!guard.ok) return guard.response;
  const sp = req.nextUrl.searchParams;
  const s = sp.get("status");
  if (s !== null && !(SUBSCRIBER_STATUS_FILTERS as readonly string[]).includes(s)) {
    return NextResponse.json({ error: "validation_error", message: "status must be all, confirmed, pending or unsubscribed.", retryable: false }, { status: 400 });
  }
  const status = s === "confirmed" ? ("confirmed" as const) : s === "pending" ? ("pending" as const) : s === "unsubscribed" ? ("unsubscribed" as const) : undefined;
  const lp = parseListParams(sp);
  const where = { tenantId: guard.tenantId, ...(status ? { status } : {}), ...(lp.q ? { email: { contains: likeLiteral(lp.q), mode: "insensitive" as const } } : {}) };
  const out = await withTenantContext(guard.tenantId, async (tx) => {
    const total = await tx.newsletterSubscriber.count({ where });
    const meta = pageMeta(total, lp.page, lp.pageSize);
    const rows = await tx.newsletterSubscriber.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (meta.page - 1) * meta.pageSize,
      take: meta.pageSize,
      select: { id: true, email: true, status: true, createdAt: true, confirmedAt: true, unsubscribedAt: true },
    });
    const grouped = await tx.newsletterSubscriber.groupBy({ by: ["status"], where: { tenantId: guard.tenantId }, _count: { _all: true } });
    return { rows, meta, grouped };
  });
  const counts = { confirmed: 0, pending: 0, unsubscribed: 0 };
  for (const g of out.grouped) counts[g.status] = g._count._all;
  const subscribers: SubscriberDTO[] = out.rows.map((r) => ({
    id: r.id, email: r.email, status: r.status, createdAt: r.createdAt.toISOString(),
    confirmedAt: r.confirmedAt?.toISOString() ?? null, unsubscribedAt: r.unsubscribedAt?.toISOString() ?? null,
  }));
  return NextResponse.json({ subscribers, counts, ...out.meta }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
