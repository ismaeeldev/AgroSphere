import { NextResponse } from "next/server";
import { requirePlatformOwner } from "@/lib/billing/owner-route";
import { getTenantUsage } from "@/lib/billing/metering";
import { withErrorHandling } from "@/lib/with-error-handling";

// A-013: same id shape check as the invoices route; a NUL / oversized id used to reach PostgreSQL and come back as a 500 "usage_failed".
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

async function GETImpl(_req: Request, ctx: { params: Promise<{ tenantId: string }> }) {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  const { tenantId } = await ctx.params;
  if (!ID_RE.test(tenantId)) return NextResponse.json({ error: "invalid_input", message: "Invalid tenant.", retryable: false }, { status: 400 });
  try {
    const usage = await getTenantUsage(tenantId);
    if (!usage) return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
    return NextResponse.json(usage);
  } catch (err) {
    console.error("[billing-usage] failed", err);
    return NextResponse.json({ error: "usage_failed", message: "Could not load usage.", retryable: true }, { status: 500 });
  }
}

export const GET = withErrorHandling(GETImpl);
