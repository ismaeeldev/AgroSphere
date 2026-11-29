import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { getStorageQuotaStatus } from "@/lib/storage-quota";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 6.4 — read-only usage/cap report, consumed by the product (and reusable by the
// category) create/edit form's client-side storage-quota pre-check, per the UI Reference's
// "fetched with the form" framing. This is a UX convenience ONLY — the real enforcement is
// checkStorageQuota, re-verified server-side on every upload route regardless of what this
// endpoint reports.
async function GETImpl(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["product_manager", "tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/products"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  // Same source of truth as the enforcement itself (editable Feature Gating Matrix `storage-gb`, SRS 5.4.1): reporting a different cap than the one enforced would mislead the pre-check.
  const { usedBytes, capBytes } = await getStorageQuotaStatus(tenantId, 0);
  return NextResponse.json({ usedBytes, capBytes });
}

export const GET = withErrorHandling(GETImpl);
