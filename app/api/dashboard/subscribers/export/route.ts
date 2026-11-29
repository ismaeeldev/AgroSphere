import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { generateCsv, type CsvColumn } from "@/lib/csv";
import { checkSubscriberExportRateLimit, guardSubscribersRoute } from "@/lib/newsletter/route-guard";
import { SUBSCRIBERS_PATH, SUBSCRIBER_EXPORT_LIMIT, SUBSCRIBER_STATUS_FILTERS } from "@/lib/newsletter/shared";
import { likeLiteral } from "@/lib/dashboard-list-params";
import { withErrorHandling } from "@/lib/with-error-handling";

type Row = { email: string; status: string; consentAt: Date; confirmedAt: Date | null; unsubscribedAt: Date | null };
const COLUMNS: CsvColumn<Row>[] = [
  { header: "email", value: (r) => r.email },
  { header: "status", value: (r) => r.status },
  { header: "consentAt", value: (r) => r.consentAt },
  { header: "confirmedAt", value: (r) => r.confirmedAt },
  { header: "unsubscribedAt", value: (r) => r.unsubscribedAt },
];

// GET ?status= &q= - CSV of the subscriber list (same filters as the list). Default: confirmed only, the addresses you may mail.
async function GETImpl(req: NextRequest) {
  const guard = await guardSubscribersRoute(req, `${SUBSCRIBERS_PATH}/export`);
  if (!guard.ok) return guard.response;
  const limited = await checkSubscriberExportRateLimit(guard.tenantId, guard.actor.id);
  if (limited) return limited as NextResponse;
  const s = req.nextUrl.searchParams.get("status") ?? "confirmed";
  if (!(SUBSCRIBER_STATUS_FILTERS as readonly string[]).includes(s)) {
    return NextResponse.json({ error: "validation_error", message: "Invalid status.", retryable: false }, { status: 400 });
  }
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  const where = { tenantId: guard.tenantId, ...(s !== "all" ? { status: s as "confirmed" | "pending" | "unsubscribed" } : {}), ...(q ? { email: { contains: likeLiteral(q), mode: "insensitive" as const } } : {}) };
  const rows = await withTenantContext(guard.tenantId, async (tx) => {
    const found = await tx.newsletterSubscriber.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: SUBSCRIBER_EXPORT_LIMIT + 1,
      select: { email: true, status: true, consentAt: true, confirmedAt: true, unsubscribedAt: true },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id, actorNameSnapshot: guard.actor.nameSnapshot, tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.SUBSCRIBERS_EXPORTED, targetType: "Tenant", targetId: guard.tenantId,
        metadata: { rowCount: Math.min(found.length, SUBSCRIBER_EXPORT_LIMIT), status: s, truncated: found.length > SUBSCRIBER_EXPORT_LIMIT },
      },
    });
    return found;
  });
  const truncated = rows.length > SUBSCRIBER_EXPORT_LIMIT;
  const csv = generateCsv(truncated ? rows.slice(0, SUBSCRIBER_EXPORT_LIMIT) : rows, COLUMNS);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="subscribers-${s}-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Truncated": truncated ? "true" : "false",
    },
  });
}

export const GET = withErrorHandling(GETImpl);
