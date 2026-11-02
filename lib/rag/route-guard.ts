import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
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
): Promise<{ ok: true; tenantId: string; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(ROLES, req.headers.get("x-tenant-id") ?? "", "business", undefined, req.method, path);
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: (ctx.session!.user as { id: string }).id };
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
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(ROLES, tenantId, "business", undefined, "GET", path);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "plan_required") return { tenantId, planRequired: true };
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  return { tenantId, planRequired: false };
}
