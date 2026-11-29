import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { markNotificationsRead } from "@/lib/dashboard-notifications";
import { NOTIFICATION_KEYS } from "@/lib/dashboard-notifications-shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { items: [{ key, fingerprint }] } - remember, for THIS user only, which notification state they have seen.
// A UI preference, not a business event, so it is deliberately not audit-logged. Any staff role may call it.
const STAFF = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;
const schema = z.object({ items: z.array(z.object({ key: z.enum(NOTIFICATION_KEYS), fingerprint: z.string().min(1).max(20) })).min(1).max(NOTIFICATION_KEYS.length) });

async function handler(req: NextRequest) {
  let tenantId: string;
  let userId: string;
  try {
    const ctx = await guardDashboardRoute([...STAFF], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard");
    tenantId = ctx.resolvedTenantId!;
    userId = (ctx.session!.user as { id: string }).id;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "validation_error", message: "Send { items: [{ key, fingerprint }] }.", retryable: false }, { status: 400 });
  const saved = await markNotificationsRead(tenantId, userId, parsed.data.items);
  return NextResponse.json({ saved }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
