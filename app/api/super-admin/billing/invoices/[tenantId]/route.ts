import { NextResponse } from "next/server";
import { requirePlatformOwner } from "@/lib/billing/owner-route";
import { getTenantInvoices } from "@/lib/billing/invoices";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.1 - GET-only, platform_owner only: a tenant's platform invoice history for /super-admin/billing.
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

async function GETImpl(_req: Request, ctx: { params: Promise<{ tenantId: string }> }) {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  const { tenantId } = await ctx.params;
  if (!ID_RE.test(tenantId)) return NextResponse.json({ error: "invalid_input", message: "Invalid tenant.", retryable: false }, { status: 400 });
  try {
    const invoices = await getTenantInvoices(tenantId);
    if (!invoices) return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
    return NextResponse.json({ invoices }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "invoices_failed", message: "Could not load invoices.", retryable: true }, { status: 500 });
  }
}

export const GET = withErrorHandling(GETImpl);
