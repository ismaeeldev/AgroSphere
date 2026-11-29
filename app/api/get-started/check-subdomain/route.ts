import { clientIp } from "@/lib/rate-limit/ip";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkSubdomainRateLimit } from "@/lib/get-started-rate-limit";
import { isReservedSubdomain } from "@/lib/reserved-subdomains";
import { withErrorHandling } from "@/lib/with-error-handling";

// Advisory-only check against Tenant.subdomain (SRS 1.5's "race condition" framing) — the
// atomic claim happens at actual submission time via the unique constraint, not here. This is a
// GET, not a state-changing route, so it is intentionally NOT wrapped with withCsrfCheck (per
// lib/csrf.ts's own scope — CSRF protection applies to mutating routes; a plain availability
// read has no state to forge a change against). It IS rate-limited, since it's a fully public,
// unauthenticated, high-frequency read with no session gating — a real low-cost enumeration/DoS
// vector left unlimited.
async function GETImpl(req: NextRequest) {
  const subdomain = req.nextUrl.searchParams.get("subdomain");
  if (!subdomain || !/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/.test(subdomain)) {
    return NextResponse.json(
      { error: "invalid_input", message: "Subdomain must be 3-63 lowercase letters, numbers, or hyphens, and cannot start or end with a hyphen.", retryable: false },
      { status: 400 }
    );
  }

  const ip = clientIp(req.headers);
  const withinLimit = await checkSubdomainRateLimit(ip);
  if (!withinLimit) {
    return rateLimitedResponse(60, "Too many requests — please slow down.") as NextResponse; // 30 per 60 s window
  }

  // Module 5.5 — a deleted tenant's row is never actually removed (only hardDeletedAt is set, by
  // the 30-day expiry job), so its subdomain's unique constraint keeps it permanently claimed
  // regardless of subdomainRetired's own value — this existence check alone already correctly
  // rejects a retired subdomain. subdomainRetired remains the authoritative semantic source of
  // truth per SRS 2.2.3 ("the subdomain is permanently retired... even after the 30-day window
  // closes") for any future code path that might query by that flag directly rather than by row
  // existence (e.g. if a later module ever needs to distinguish "never used" from "retired"
  // without a live row to check).
  // Reserved names are never available (admin.<root> is the platform console, www.<root> the marketing host, ...).
  if (subdomain.slice(2, 4) === "--") return NextResponse.json({ available: false, reason: "invalid" }); // IDN/punycode look-alike labels are never issued (lib/reserved-subdomains.ts)
  if (isReservedSubdomain(subdomain)) return NextResponse.json({ available: false, reason: "reserved" });

  const existing = await prisma.tenant.findUnique({ where: { subdomain }, select: { id: true } });
  return NextResponse.json({ available: !existing });
}

export const GET = withErrorHandling(GETImpl);
