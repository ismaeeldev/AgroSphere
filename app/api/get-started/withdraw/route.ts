import { NextRequest, NextResponse } from "next/server";
import { withdrawApplication } from "@/lib/applications/withdraw";
import { withCsrfCheck } from "@/lib/csrf";
import { verifyStatusToken } from "@/lib/application-status-token";
import { clientIp } from "@/lib/rate-limit/ip";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/get-started/withdraw { token } - F-102. The applicant withdraws a PENDING application from the status page: it becomes `rejected` with the
// reason "Withdrawn by the applicant", the same terminal state as a review rejection, so the subdomain is free again for a corrected application.
// The signed status token is the credential (it is in the applicant's confirmation email); a conditional update makes a repeat or a race harmless.
async function handler(req: NextRequest) {
  const ip = clientIp(req.headers);
  const rl = await limit({ prefix: "ratelimit:application-withdraw", key: ip, limit: 5, windowSec: 3600, onError: "memory" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;
  const body = await req.json().catch(() => null);
  const tenantId = typeof body?.token === "string" ? verifyStatusToken(body.token) : null;
  if (!tenantId) return NextResponse.json({ error: "invalid_token", message: "This link is not valid.", retryable: false }, { status: 400 });
  const r = await withdrawApplication(tenantId);
  if (!r.withdrawn) return NextResponse.json({ error: "not_pending", message: "Only an application that is still under review can be withdrawn.", retryable: false }, { status: 409 });
  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(null, handler));
