import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { limit } from "@/lib/rate-limit/limit";
import { requestStoreDeletion } from "@/lib/tenant-deletion-request";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/dashboard/settings/deletion-request - F-440. Owner-only, MFA-guarded request to delete the store. Creates a support ticket for the
// platform team; nothing is deleted here. Idempotent while a request is open.
const PATH = "/dashboard/settings";

async function handler(req: NextRequest) {
  let tenantId: string;
  let actor: { id: string; name: string; email: string | null };
  try {
    const ctx = await guardDashboardRoute(["tenant_owner"], req.headers.get("x-tenant-id") ?? "", undefined, "dashboard-billing", req.method, PATH);
    tenantId = ctx.resolvedTenantId!;
    const u = ctx.session?.user as { id?: string; name?: string | null; email?: string | null } | undefined;
    if (!u?.id) return NextResponse.json({ error: "unauthenticated", message: "Sign in required.", retryable: false }, { status: 401 });
    actor = { id: u.id, name: u.name ?? u.email ?? "Owner", email: u.email ?? null };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const rl = await limit({ prefix: "ratelimit:tenant-deletion-request", key: tenantId, limit: 3, windowSec: 86_400, onError: "memory" });
  if (!rl.success) return NextResponse.json({ error: "rate_limited", message: "Too many requests today. Try again tomorrow.", retryable: true }, { status: 429 });
  const r = await requestStoreDeletion(tenantId, actor);
  if (r.kind === "rate_limited") return NextResponse.json({ error: "rate_limited", message: "Too many support requests this hour. Try again later.", retryable: true }, { status: 429 });
  if (r.kind === "created") await writeTenantAudit(tenantId, actor, AUDIT_ACTIONS.TENANT_DELETION_REQUESTED, { type: "SupportTicket", id: r.ticketId });
  return NextResponse.json({ success: true, alreadyOpen: r.kind === "already_open", ticketId: r.ticketId });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
