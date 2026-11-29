import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { limit } from "@/lib/rate-limit/limit";
import { LOT_PATTERN } from "@/lib/orders/recall-report";
import { RECALL_MESSAGE_MAX, RECALL_MESSAGE_MIN, sendRecallNotices } from "@/lib/orders/recall-notice";
import { prisma } from "@/lib/prisma";
import { readRecallNoticeSummary, recordRecallNotices } from "@/lib/orders/recall-notice-log";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/dashboard/orders/recall/notify { lot, message, confirm: true } - F-1114. Owner/admin only (a mass email to customers): one safety notice per
// distinct buyer of the lot. Rate limited to 3 per hour per store; audited with the counts (never the addresses).
const ROLES = ["tenant_owner", "tenant_admin"] as const;
async function postHandler(req: NextRequest) {
  let tenantId: string;
  let actor: { id: string; name: string };
  try {
    const ctx = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/orders");
    tenantId = ctx.resolvedTenantId!;
    const u = ctx.session?.user as { id?: string; name?: string | null } | undefined;
    actor = { id: u?.id ?? "", name: u?.name ?? "Owner" };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const body = await req.json().catch(() => null);
  const bad = (message: string, status = 400) => NextResponse.json({ error: "validation_error", message, retryable: false }, { status });
  const lot = typeof body?.lot === "string" ? body.lot.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!LOT_PATTERN.test(lot)) return bad("Enter the lot or batch number exactly as printed on the pack.");
  if (message.length < RECALL_MESSAGE_MIN || message.length > RECALL_MESSAGE_MAX) return bad(`The notice must be ${RECALL_MESSAGE_MIN}-${RECALL_MESSAGE_MAX} characters.`);
  if (body?.confirm !== true) return bad("Confirm that you want to email every buyer of this lot.");
  const rl = await limit({ prefix: "ratelimit:recall-notice", key: tenantId, limit: 3, windowSec: 3600, onError: "memory" });
  if (!rl.success) return NextResponse.json({ error: "rate_limited", message: "You can send 3 recall notices per hour.", retryable: true }, { status: 429 });
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, supportEmail: true } });
  const r = await sendRecallNotices(tenantId, { lot, message, storeName: t?.name ?? "the store", supportEmail: t?.supportEmail ?? null });
  if (!r.ok) return NextResponse.json({ error: r.code, message: r.message, retryable: false }, { status: r.code === "no_buyers" ? 404 : 413 });
  await recordRecallNotices(tenantId, lot, r.outcomes ?? []).catch(() => undefined); // F-1318: who was notified, and when
  const summary = await readRecallNoticeSummary(tenantId, lot).catch(() => null);
  await writeTenantAudit(tenantId, actor, AUDIT_ACTIONS.RECALL_NOTICE_SENT, { type: "Tenant", id: tenantId }, { lot, recipients: r.recipients, sent: r.sent, failed: r.failed });
  return NextResponse.json({ success: true, recipients: r.recipients, sent: r.sent, failed: r.failed, totalNotified: summary?.notifiedCustomers ?? null });
}
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));
