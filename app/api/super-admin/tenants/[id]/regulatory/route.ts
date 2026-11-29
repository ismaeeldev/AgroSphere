import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { demoTenantGuard } from "@/lib/demo/protect";
import { applyRegulatoryAction, sendRegulatoryNotification } from "@/lib/regulatory-review";
import { withErrorHandling } from "@/lib/with-error-handling";

// SA-026 / SA-213: owner-only "Clear regulatory review" / "Reset to pending" with a required note, step-up, audit, tenant notification.
const schema = z.object({ action: z.enum(["clear", "reset"]), note: z.string().trim().min(3).max(1000) });

const STATUS: Record<string, number> = { not_found: 404, deleted: 409, no_review: 409, not_pending: 409, not_approved: 409 };

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;
  const stepUp = enforceStepUp(req, actor?.id);
  if (stepUp) return stepUp;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;
  const demoBlock = await demoTenantGuard(tenantId);
  if (demoBlock) return demoBlock;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input", message: "An action (clear or reset) and a note of at least 3 characters are required.", retryable: false }, { status: 400 });
  }
  const result = await applyRegulatoryAction({
    tenantId,
    action: parsed.data.action,
    note: parsed.data.note,
    actor: { id: actor?.id ?? null, name: actor?.name ?? actor?.email ?? "platform-admin" },
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.code, message: "This regulatory action is not valid for the tenant's current state.", retryable: false }, { status: STATUS[result.code] ?? 409 });
  }
  const notified = result.notify ? await sendRegulatoryNotification(result.notify) : false;
  return NextResponse.json({ success: true, status: result.to, deactivatedProducts: result.deactivated, tenantNotified: notified });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
