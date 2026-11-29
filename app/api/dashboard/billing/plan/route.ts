import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { limit } from "@/lib/rate-limit/limit";
import { requestPlanChange, setCancelAtPeriodEnd } from "@/lib/billing/self-service";
import { withErrorHandling } from "@/lib/with-error-handling";

// SD-102: self-service plan change and cancellation for the tenant OWNER (MFA-guarded by the dashboard guard, never while impersonating).
//   POST { action: "change", plan, acknowledgeOverQuota? } | { action: "cancel" } | { action: "resume" }
const PATH = "/api/dashboard/billing/plan";
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("change"), plan: z.enum(["startup", "standard", "business"]), acknowledgeOverQuota: z.boolean().optional() }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("resume") }),
]);

const STATUS: Record<string, number> = { no_subscription: 409, not_active: 409, downgrade_over_quota: 409, not_found: 404, stripe_error: 502 };
const MESSAGE: Record<string, string> = {
  no_subscription: "Start your monthly plan first; there is no active subscription to change.",
  not_active: "Your store must be active to change the plan.",
  downgrade_over_quota: "Your store is above the limits of the plan you chose.",
  not_found: "Not available for this store.",
  stripe_error: "The payment provider could not apply the change. Nothing was changed; please try again.",
};

async function POSTImpl(req: NextRequest) {
  let tenantId: string;
  let actor: { id: string; name: string };
  try {
    const ctx = await guardDashboardRoute(["tenant_owner"], req.headers.get("x-tenant-id") ?? "", undefined, "dashboard-billing", req.method, PATH);
    tenantId = ctx.resolvedTenantId!;
    const u = ctx.session?.user as { id?: string; name?: string | null; email?: string | null; isImpersonation?: boolean } | undefined;
    if (u?.isImpersonation) return NextResponse.json({ error: "read_only_impersonation", message: "Not available during a support session.", retryable: false }, { status: 403 });
    actor = { id: u?.id ?? "unknown", name: u?.name ?? u?.email ?? "owner" };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const rl = await limit({ prefix: "ratelimit:plan-change", key: tenantId, limit: 10, windowSec: 600, onError: "memory" });
  if (!rl.success) return NextResponse.json({ error: "rate_limited", message: "Too many plan changes. Try again later.", retryable: true }, { status: 429 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_input", message: "Invalid request.", retryable: false }, { status: 400 });
  const b = parsed.data;

  if (b.action === "change") {
    const r = await requestPlanChange(tenantId, b.plan, { acknowledgeOverQuota: b.acknowledgeOverQuota, actor });
    if (!r.ok) return NextResponse.json({ error: r.error, message: MESSAGE[r.error], retryable: r.error === "stripe_error", ...(r.over ? { over: r.over } : {}) }, { status: STATUS[r.error] ?? 400 });
    return NextResponse.json({ ok: true, result: r.kind, effectiveAt: r.effectiveAt ?? null });
  }
  const r = await setCancelAtPeriodEnd(tenantId, b.action === "cancel", { actor });
  if (!r.ok) return NextResponse.json({ error: r.error, message: MESSAGE[r.error], retryable: r.error === "stripe_error" }, { status: STATUS[r.error] ?? 400 });
  return NextResponse.json({ ok: true, cancelAtPeriodEnd: r.cancelAtPeriodEnd, periodEnd: r.periodEnd });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, POSTImpl));
