import { NextRequest, NextResponse } from "next/server";
import { guardBundlesRoute } from "@/lib/bundles/route-guard";
import { countBundlesNeedingAttention } from "@/lib/bundles/server";

// Sidebar badge source: how many bundles are flagged needsAttention.
export async function GET(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ count: await countBundlesNeedingAttention(guard.tenantId) });
}
