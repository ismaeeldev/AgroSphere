import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardSupportInboxRoute } from "@/lib/support-inbox/route-guard";
import { INBOX_LIST_LIMIT, SUPPORT_INBOX_PATH, type CustomerMessageDTO } from "@/lib/support-inbox/shared";
import { parseListParams, pageMeta, likeLiteral } from "@/lib/dashboard-list-params";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?status=open|resolved|all - customer messages for this tenant, newest first.
// Optional numbered pages: ?page=&pageSize=&q= (pageSize capped at 100; q matches subject, name, email). Without
// page/pageSize the legacy capped list is returned unchanged; with them the response also carries
// { page, pageSize, total, pageCount }.
async function GETImpl(req: NextRequest) {
  const guard = await guardSupportInboxRoute(req, SUPPORT_INBOX_PATH);
  if (!guard.ok) return guard.response;
  const sp = req.nextUrl.searchParams;
  const s = sp.get("status");
  if (s !== null && s !== "open" && s !== "resolved" && s !== "all") {
    return NextResponse.json({ error: "validation_error", message: "status must be open, resolved or all.", retryable: false }, { status: 400 });
  }
  const status = s === "resolved" ? ("resolved" as const) : s === "all" ? undefined : ("open" as const);
  const lp = parseListParams(sp);
  const toDto = (r: { id: string; name: string; email: string; subject: string; body: string; status: string; createdAt: Date; resolvedAt: Date | null; customerId: string | null }): CustomerMessageDTO => ({
    id: r.id, name: r.name, email: r.email, subject: r.subject, body: r.body, status: r.status as CustomerMessageDTO["status"],
    createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString() ?? null, fromCustomer: r.customerId !== null,
  });
  if (lp.paginated) {
    const where = {
      tenantId: guard.tenantId,
      ...(status ? { status } : {}),
      ...(lp.q ? { OR: [{ subject: { contains: likeLiteral(lp.q), mode: "insensitive" as const } }, { name: { contains: likeLiteral(lp.q), mode: "insensitive" as const } }, { email: { contains: likeLiteral(lp.q), mode: "insensitive" as const } }] } : {}),
    };
    const { rows, meta } = await withTenantContext(guard.tenantId, async (tx) => {
      const total = await tx.customerMessage.count({ where });
      const meta = pageMeta(total, lp.page, lp.pageSize);
      const rows = await tx.customerMessage.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (meta.page - 1) * meta.pageSize, take: meta.pageSize });
      return { rows, meta };
    });
    return NextResponse.json({ messages: rows.map(toDto), ...meta }, { headers: { "Cache-Control": "no-store" } });
  }
  const rows = await withTenantContext(guard.tenantId, (tx) =>
    tx.customerMessage.findMany({
      where: { tenantId: guard.tenantId, ...(status ? { status } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: INBOX_LIST_LIMIT,
    })
  );
  return NextResponse.json({ messages: rows.map(toDto) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
