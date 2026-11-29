import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { STAFF_ROLES } from "@/lib/staff-roles";
import { dismissAnnouncement } from "@/lib/platform-settings/announcements";
import { withErrorHandling } from "@/lib/with-error-handling";

// Per-user dismissal. A `critical` announcement is never dismissible (server-enforced, not just hidden in the UI).
async function handler(req: NextRequest, ...args: unknown[]) {
  try {
    const ctx = await guardDashboardRoute([...STAFF_ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/announcements/dismiss");
    const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
    const r = await dismissAnnouncement(ctx.resolvedTenantId!, ctx.session!.user.id!, id);
    if (r === "not_found") return NextResponse.json({ error: "not_found", message: "Announcement not found.", retryable: false }, { status: 404 });
    if (r === "not_dismissible") return NextResponse.json({ error: "not_dismissible", message: "Critical announcements cannot be dismissed.", retryable: false }, { status: 403 });
    return NextResponse.json({ success: true });
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res;
    throw e;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
