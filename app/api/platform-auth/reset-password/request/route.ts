import { clientIp } from "@/lib/rate-limit/ip";
import { NextRequest, NextResponse, after } from "next/server";
import { processPlatformResetRequest } from "@/lib/password-reset-service";
import { checkResetRateLimit, RESET_RATE_WINDOW_SECONDS } from "@/lib/reset-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";

// Platform (admin host) password-reset request, SRS 5.1.9 point 1: "Platform reset requests are scoped by email alone."
// null resolvedSubdomain: withCsrfCheck's expectedOrigins(null) branch checks against ROOT_DOMAIN/PLATFORM_HOST. Like the tenant
// route, the generic response is returned before any lookup; lookup, token, audit row and email run in after().
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // Same canonical form the platform login uses (NFKC + trim + lower-case).
  const email = typeof body?.email === "string" ? body.email.normalize("NFKC").trim().toLowerCase() : undefined;
  if (!email || email.length < 3 || email.length > 254 || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\s]/.test(email) || !email.includes("@")) {
    return NextResponse.json({ error: "Invalid request", message: "Invalid request", retryable: false }, { status: 400 });
  }

  const withinLimit = await checkResetRateLimit(clientIp(req.headers), email);
  if (!withinLimit) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many requests. Please try again later.") as NextResponse;
  }

  after(async () => {
    try {
      await processPlatformResetRequest(email);
    } catch (err) {
      console.error("[platform-reset/request] failed", err instanceof Error ? err.name : "unknown");
    }
  });

  return NextResponse.json({ message: "If an account exists, a reset link has been sent." });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
