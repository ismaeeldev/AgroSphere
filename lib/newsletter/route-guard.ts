import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";

// Subscribers are customer PII, so the roles mirror Customers (SRS 3.9.0b gap-fill): tenant_owner / tenant_admin only, every plan.
export const SUBSCRIBER_ROLES: Role[] = ["tenant_owner", "tenant_admin"];

export interface SubscriberActor {
  id: string;
  nameSnapshot: string;
}

export async function guardSubscribersRoute(
  req: NextRequest,
  path: string
): Promise<{ ok: true; tenantId: string; actor: SubscriberActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(SUBSCRIBER_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, path);
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; roles: Role[] };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

/** null = allowed; otherwise the 429 to return. 10 exports / 10 min per staff user. */
export async function checkSubscriberExportRateLimit(tenantId: string, userId: string): Promise<Response | null> {
  const r = await limit({ prefix: "ratelimit:subscriber-export", key: `${tenantId}:${userId}`, limit: 10, windowSec: 600, onError: "memory", logTag: "subscriber-export" });
  return r.success ? null : rateLimitedResponse(r.retryAfterSeconds, "Too many exports. Wait a moment and try again.");
}
