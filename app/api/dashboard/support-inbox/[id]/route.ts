import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardSupportInboxRoute } from "@/lib/support-inbox/route-guard";
import { SUPPORT_INBOX_PATH, resolveSchema } from "@/lib/support-inbox/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH { status: "open" | "resolved" } - mark a customer message resolved (or reopen it).
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const guard = await guardSupportInboxRoute(req, `${SUPPORT_INBOX_PATH}/resolve`);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const parsed = resolveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "validation_error", message: "Send exactly { status: \"open\" | \"resolved\" }.", retryable: false }, { status: 400 });
  const resolved = parsed.data.status === "resolved";
  const count = await withTenantContext(guard.tenantId, async (tx) => {
    const r = await tx.customerMessage.updateMany({
      where: { id, tenantId: guard.tenantId },
      data: { status: parsed.data.status, resolvedAt: resolved ? new Date() : null, resolvedBy: resolved ? guard.userId : null },
    });
    return r.count;
  });
  if (count === 0) return NextResponse.json({ error: "not_found", message: "Message not found.", retryable: false }, { status: 404 });
  return NextResponse.json({ id, status: parsed.data.status });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
