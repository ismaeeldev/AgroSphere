import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { resetStaffMfa } from "@/lib/mfa-admin-reset";
import { withErrorHandling } from "@/lib/with-error-handling";

// Closing pass F: owner/admin resets ANOTHER staff member's MFA when they lost the authenticator and every recovery code.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(["tenant_owner", "tenant_admin"], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/staff/mfa-reset");
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null; roles: string[] };
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: targetUserId } = await params;
  const r = await resetStaffMfa({ tenantId: guardCtx.resolvedTenantId!, actor, targetUserId });
  if (r.ok) return NextResponse.json({ success: true });
  const map = {
    self: [400, "self_action_blocked", "Use your own two-step reset in Account settings."],
    forbidden: [403, "forbidden", "You cannot reset this account's two-step verification. The store owner's is reset by AgroSphere support."],
    not_enrolled: [409, "not_enrolled", "This person has no two-step verification set up."],
    not_found: [404, "not_found", "Staff member not found."],
  } as const;
  const [status, error, message] = map[r.reason];
  return NextResponse.json({ error, message, retryable: false }, { status });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
