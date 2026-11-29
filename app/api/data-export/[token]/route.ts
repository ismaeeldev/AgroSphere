import { NextRequest, NextResponse } from "next/server";
import { consumeExportLink } from "@/lib/customer-export-links";
import { clientIp } from "@/lib/rate-limit/ip";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// B-11 (SRS 2.2.3): public, token-authenticated download of ONE customer's data export created when their store was deleted.
// The token is the credential (256-bit random, only its hash is stored); the response is the archive for that single customer, never listing
// anything else. GET is safe here: it changes nothing but a downloadedAt stamp, and a cross-site GET cannot read the response.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ token: string }> };
  const { token } = await params;
  const rl = await limit({ prefix: "ratelimit:data-export-link", key: clientIp(req.headers), limit: 20, windowSec: 3600, onError: "memory", logTag: "data-export-link" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Please try again later.") as NextResponse;
  const r = await consumeExportLink(token);
  if (!r.ok) {
    const status = r.reason === "expired" || r.reason === "cancelled" ? 410 : 404;
    return NextResponse.json({ error: r.reason === "invalid" ? "not_found" : "link_unavailable", message: "This download link is not available." }, { status, headers: { "Cache-Control": "no-store" } });
  }
  return new NextResponse(JSON.stringify(r.archive, null, 2), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${r.filename}"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

export const GET = withErrorHandling(handler);
