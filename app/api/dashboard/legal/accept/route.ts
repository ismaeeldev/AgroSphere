import { NextRequest, NextResponse } from "next/server";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { recordOwnerAcceptance } from "@/lib/legal-gate";
import { LegalNotPublishedError } from "@/lib/legal-acceptance";

// POST /api/dashboard/legal/accept - F-124 / F-619. The store OWNER accepts the Terms, Privacy Policy and DPA versions in force now. Recorded as an
// append-only audit row pinning the exact versions. Not available while impersonating (a platform operator must never accept on the owner's behalf).
async function handler(req: NextRequest) {
  const guard = await guardSelfServiceRoute(req, "/dashboard/legal/accept");
  if (!guard.ok) return guard.response;
  const user = guard.session.user;
  if (user.isImpersonation) return NextResponse.json({ error: "forbidden", message: "Not available while impersonating.", retryable: false }, { status: 403 });
  if (!user.roles.includes("tenant_owner")) return NextResponse.json({ error: "forbidden", message: "Only the store owner can accept the legal documents.", retryable: false }, { status: 403 });
  const rl = await limit({ prefix: "ratelimit:legal-accept", key: user.id, limit: 10, windowSec: 900 });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Try again later.") as NextResponse;
  try {
    const versions = await recordOwnerAcceptance(guard.tenantId, { id: user.id, name: user.name ?? user.email ?? "owner" });
    return NextResponse.json({ success: true, versions });
  } catch (err) {
    if (err instanceof LegalNotPublishedError) return NextResponse.json({ error: "unavailable", message: "The legal documents are not published yet.", retryable: true }, { status: 503 });
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
