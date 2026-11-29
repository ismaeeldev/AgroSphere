import { NextResponse } from "next/server";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import type { BillingActor } from "./settings";

// Module 13.1 - shared guard for every /api/super-admin/billing route: platform_owner ONLY (platform_staff is rejected with the
// standard 403 shape by the pipeline requireRole step), MFA enforced by the same pipeline. Mutating routes wrap their handler in
// withCsrfCheck(null, ...) (Super Admin routes use the platform/marketing root origin).
export async function requirePlatformOwner(): Promise<{ actor: BillingActor } | { response: NextResponse }> {
  try {
    const ctx = await guardSuperAdminRoute(["platform_owner"]);
    const u = ctx.session?.user;
    return { actor: { id: u?.id ?? null, name: u?.name ?? u?.email ?? "platform-owner" } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { response: res };
    throw err;
  }
}

export const badRequest = (message: string, extra?: Record<string, unknown>) =>
  NextResponse.json({ error: "invalid_input", message, retryable: false, ...extra }, { status: 400 });

// RX5: the sensitive billing mutations (grace period, plan list price, feature matrix) additionally require a fresh MFA step-up.
export async function requirePlatformOwnerStepUp(req: Request): Promise<{ actor: BillingActor } | { response: NextResponse }> {
  const g = await requirePlatformOwner();
  if ("response" in g) return g;
  const denied = enforceStepUp(req, g.actor.id);
  return denied ? { response: denied } : g;
}
