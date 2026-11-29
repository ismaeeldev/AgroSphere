import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { guardSubscribersRoute } from "@/lib/newsletter/route-guard";
import { SUBSCRIBERS_PATH } from "@/lib/newsletter/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// DELETE - permanently removes one subscriber (GDPR erasure on request). The audit row records the id only, never the address.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const guard = await guardSubscribersRoute(req, `${SUBSCRIBERS_PATH}/delete`);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const count = await withTenantContext(guard.tenantId, async (tx) => {
    const r = await tx.newsletterSubscriber.deleteMany({ where: { id, tenantId: guard.tenantId } });
    if (r.count > 0) {
      await tx.auditLog.create({
        data: {
          actorUserId: guard.actor.id, actorNameSnapshot: guard.actor.nameSnapshot, tenantId: guard.tenantId,
          action: AUDIT_ACTIONS.SUBSCRIBER_DELETED, targetType: "NewsletterSubscriber", targetId: id, metadata: {},
        },
      });
    }
    return r.count;
  });
  if (count === 0) return NextResponse.json({ error: "not_found", message: "Subscriber not found.", retryable: false }, { status: 404 });
  return NextResponse.json({ id, deleted: true });
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
