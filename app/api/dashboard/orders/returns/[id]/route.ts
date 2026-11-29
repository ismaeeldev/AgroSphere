import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { resolveReturnRequest } from "@/lib/returns/server";
import { RETURN_STATUSES, type ReturnStatus } from "@/lib/store-policies/shared";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH /api/dashboard/orders/returns/[id] - approve / reject / mark refunded and/or save the staff note. Audit row + customer email
// are written by resolveReturnRequest. The refund itself is the existing order refund action (the queue links to it).
const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/returns");
  if (!guard.ok) return guard.response;
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  if (!ID.test(id)) return NextResponse.json({ error: "not_found", message: "Return request not found.", retryable: false }, { status: 404 });
  const rl = await limit({ prefix: "ratelimit:return-resolve", key: `${guard.tenantId}:${guard.actor.id}`, limit: 60, windowSec: 600, onError: "memory", logTag: "return-resolve" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many changes. Please wait a moment.") as NextResponse;

  const body = (await req.json().catch(() => null)) as { status?: unknown; staffNote?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "validation_error", message: "Invalid request.", retryable: false }, { status: 400 });
  const status = typeof body.status === "string" && (RETURN_STATUSES as readonly string[]).includes(body.status) ? (body.status as ReturnStatus) : undefined;
  if (body.status !== undefined && !status) return NextResponse.json({ error: "validation_error", message: "Unknown status.", retryable: false }, { status: 400 });
  const staffNote = typeof body.staffNote === "string" ? body.staffNote : undefined;
  if (!status && staffNote === undefined) return NextResponse.json({ error: "validation_error", message: "Nothing to change.", retryable: false }, { status: 400 });

  const r = await resolveReturnRequest(guard.tenantId, { id: guard.actor.id, nameSnapshot: guard.actor.nameSnapshot }, id, { status, staffNote });
  if (r.ok) return NextResponse.json({ request: r.row });
  const code = r.error === "not_found" ? 404 : r.error === "invalid_transition" || r.error === "refund_not_issued" ? 409 : 400;
  return NextResponse.json({ error: r.error, message: r.message, retryable: false }, { status: code });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
