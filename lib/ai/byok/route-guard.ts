// Guard for the company AI key / limits / usage routes (R-6, R-36). Business plan only (Startup/Standard are refused by the plan step).
// Reads: owner and admin (read-only for admin; finance is NOT admitted because the page that hosts this is owner/admin only). Writes: owner only. The pipeline's MFA step applies. Impersonation sessions are rejected for
// EVERY method including GET (the generic guard only blocks mutating methods and skips role checks for impersonation).
import { NextResponse, type NextRequest } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";

export const AI_BYOK_READ_ROLES: Role[] = ["tenant_owner", "tenant_admin"]; // same as the AI settings PAGE (it also hosts the chatbot persona form): API and page stay consistent
export const AI_BYOK_WRITE_ROLES: Role[] = ["tenant_owner"];
export const AI_BYOK_PATH = "/dashboard/ai/settings";

export type AiByokGuard = { ok: true; tenantId: string; actor: { id: string; nameSnapshot: string }; canWrite: boolean } | { ok: false; response: NextResponse };

export async function guardAiByokRoute(req: NextRequest, mode: "read" | "write"): Promise<AiByokGuard> {
  try {
    const ctx = await guardDashboardRoute(mode === "write" ? AI_BYOK_WRITE_ROLES : AI_BYOK_READ_ROLES, req.headers.get("x-tenant-id") ?? "", "business", undefined, req.method, AI_BYOK_PATH);
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; isImpersonation?: boolean; roles?: string[] };
    if (user.isImpersonation) {
      return { ok: false, response: NextResponse.json({ error: "impersonation_blocked", message: "AI keys and limits cannot be viewed or changed while impersonating a company.", retryable: false }, { status: 403, headers: { "Cache-Control": "no-store" } }) };
    }
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) }, canWrite: (user.roles ?? []).includes("tenant_owner") };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}
