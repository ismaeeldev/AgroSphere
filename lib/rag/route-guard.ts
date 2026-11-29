import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { aiPageDenialTarget } from "@/lib/diagnosis/page-guard";
import { AI_DOCUMENT_ROLES, DOCUMENTS_PATH } from "./constants";

// Module 11.1 guard: tenant_owner / tenant_admin only (SRS 3.1.1: AI configuration is not delegated
// to any scoped role) AND Business plan (SRS 5.23: /dashboard/ai/*). Both are enforced server-side
// on every route and page; the minimum plan is passed explicitly here as well as being implied by
// the route map, so removing the map entry could not silently open this surface.
const ROLES = [...AI_DOCUMENT_ROLES] as Role[];

export function apiError(status: number, error: string, message: string, retryable = false, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, message, retryable, ...extra }, { status });
}

export async function guardAiRoute(
  req: NextRequest,
  path: string = DOCUMENTS_PATH,
): Promise<{ ok: true; tenantId: string; userId: string; actorName: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(ROLES, req.headers.get("x-tenant-id") ?? "", "business", undefined, req.method, path);
    const u = ctx.session!.user as { id: string; name?: string | null; email?: string | null; isImpersonation?: boolean };
    // F-3031: the same rule as the AI keys/settings guard (lib/ai/byok/route-guard.ts): staff impersonating a company
    // may not read chat transcripts or download customer documents, for any method.
    if (u.isImpersonation) {
      return { ok: false, response: NextResponse.json({ error: "impersonation_blocked", message: "AI documents and chat logs cannot be viewed or changed while impersonating a company.", retryable: false }, { status: 403, headers: { "Cache-Control": "no-store" } }) };
    }
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: u.id, actorName: u.name ?? u.email ?? "staff" };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

/**
 * Server-component gate for the two pages. Wrong role -> /dashboard/403, no session -> login;
 * a Startup/Standard tenant gets { planRequired: true } so the page renders the locked preview
 * (the repo convention: never a 404, never reachable content).
 */
export async function guardAiPage(path: string): Promise<{ tenantId: string; planRequired: boolean }> {
  const session = await auth();
  if (!session?.user?.id) redirect(`/dashboard/login?returnTo=${encodeURIComponent(path)}`);
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(ROLES, tenantId, "business", undefined, "GET", path);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "plan_required") return { tenantId, planRequired: true };
    redirect(aiPageDenialTarget(err, path));
  }
  return { tenantId, planRequired: false };
}
