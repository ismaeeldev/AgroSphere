import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { TENANT_AUDIT_PATH } from "./shared";

// Module 12.7 - tenant_owner / tenant_admin ONLY (an audit trail of STAFF actions is an oversight
// surface), Standard plan or higher. Enforced server-side on the page AND on every API route; the nav
// entry is only a convenience. The API is GET-only: there is no write route for audit rows.
export const AUDIT_ROLES: Role[] = ["tenant_owner", "tenant_admin"];

export async function guardAuditRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(AUDIT_ROLES, req.headers.get("x-tenant-id") ?? "", "standard", undefined, req.method, TENANT_AUDIT_PATH);
    return { ok: true, tenantId: ctx.resolvedTenantId! };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function auditApiError(status: number, error: string, message: string): NextResponse {
  return NextResponse.json({ error, message, retryable: false }, { status, headers: { "Cache-Control": "no-store" } });
}
