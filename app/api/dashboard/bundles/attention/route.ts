import { NextRequest, NextResponse } from "next/server";
import { guardBundlesRoute } from "@/lib/bundles/route-guard";
import { countBundlesNeedingAttention } from "@/lib/bundles/server";
import { withErrorHandling } from "@/lib/with-error-handling";

// Sidebar badge source: how many bundles are flagged needsAttention.
async function GETImpl(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ count: await countBundlesNeedingAttention(guard.tenantId) });
}

export const GET = withErrorHandling(GETImpl);
