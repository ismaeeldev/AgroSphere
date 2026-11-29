import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";

import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const schema = z.object({ name: z.string().trim().min(1).max(200) });

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/account/profile");
  if (!guard.ok) return guard.response;
  const session = guard.session;
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input", message: "A valid name is required.", retryable: false }, { status: 400 });
  }
  await withTenantContext(guard.tenantId, async (tx) => {
    await tx.user.update({ where: { id: session.user.id }, data: { name: parsed.data.name } });
    await tx.auditLog.create({
      data: {
        actorUserId: session.user.id,
        actorNameSnapshot: parsed.data.name,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.ACCOUNT_PROFILE_UPDATED,
        targetType: "User",
        targetId: session.user.id,
        metadata: {},
      },
    });
  });
  return NextResponse.json({ success: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
