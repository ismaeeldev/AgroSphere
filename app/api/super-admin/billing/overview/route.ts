import { NextResponse } from "next/server";
import { requirePlatformOwner } from "@/lib/billing/owner-route";
import { getBillingOverview } from "@/lib/billing/overview";
import { withErrorHandling } from "@/lib/with-error-handling";

async function GETImpl() {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await getBillingOverview());
  } catch (err) {
    console.error("[billing-overview] failed", err);
    return NextResponse.json({ error: "overview_failed", message: "Could not load billing overview.", retryable: true }, { status: 500 });
  }
}

export const GET = withErrorHandling(GETImpl);
