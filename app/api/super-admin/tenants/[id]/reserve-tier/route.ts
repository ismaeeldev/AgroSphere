import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { demoTenantGuard } from "@/lib/demo/protect";
import { setReserveTier } from "@/lib/stripe-reserve";
import { withErrorHandling } from "@/lib/with-error-handling";

// SA-042: owner sets Tenant.stripeReserveTier with a required reason (audited, step-up).
// MVP honesty: this is a recorded risk flag; no payout holding is applied by the platform (SRS 5.2.1 liability control is manual).
const schema = z.object({ tier: z.enum(["standard", "elevated", "high_risk"]), reason: z.string().trim().min(3).max(1000) });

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
    return NextResponse.json({ error: "invalid_input", message: "A valid tier and a reason of at least 3 characters are required.", retryable: false }, { status: 400 });
  }
  const r = await setReserveTier({ tenantId, ...parsed.data, actor: { id: actor?.id ?? null, name: actor?.name ?? actor?.email ?? "platform-admin" } });
  if (!r.ok) {
    return NextResponse.json({ error: r.code, message: r.code === "not_found" ? "Tenant not found." : "Tier is already set to that value.", retryable: false }, { status: r.code === "not_found" ? 404 : 409 });
  }
  return NextResponse.json({ success: true, from: r.from, to: r.to });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
