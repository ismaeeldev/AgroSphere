import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkSubdomainRateLimit } from "@/lib/get-started-rate-limit";

// Advisory-only check against Tenant.subdomain (SRS 1.5's "race condition" framing) — the
// atomic claim happens at actual submission time via the unique constraint, not here. This is a
// GET, not a state-changing route, so it is intentionally NOT wrapped with withCsrfCheck (per
// lib/csrf.ts's own scope — CSRF protection applies to mutating routes; a plain availability
// read has no state to forge a change against). It IS rate-limited, since it's a fully public,
// unauthenticated, high-frequency read with no session gating — a real low-cost enumeration/DoS
// vector left unlimited.
export async function GET(req: NextRequest) {
  const subdomain = req.nextUrl.searchParams.get("subdomain");
  if (!subdomain || !/^[a-z0-9-]{3,63}$/.test(subdomain)) {
    return NextResponse.json(
      { error: "invalid_input", message: "Subdomain must be 3-63 lowercase letters, numbers, or hyphens.", retryable: false },
      { status: 400 }
    );
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const withinLimit = await checkSubdomainRateLimit(ip);
  if (!withinLimit) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many requests — please slow down.", retryable: true, retryAfterSeconds: 60 },
      { status: 429 }
    );
  }

  // Module 5.5 — a deleted tenant's row is never actually removed (only hardDeletedAt is set, by
  // the 30-day expiry job), so its subdomain's unique constraint keeps it permanently claimed
  // regardless of subdomainRetired's own value — this existence check alone already correctly
  // rejects a retired subdomain. subdomainRetired remains the authoritative semantic source of
  // truth per SRS 2.2.3 ("the subdomain is permanently retired... even after the 30-day window
  // closes") for any future code path that might query by that flag directly rather than by row
  // existence (e.g. if a later module ever needs to distinguish "never used" from "retired"
  // without a live row to check).
  const existing = await prisma.tenant.findUnique({ where: { subdomain }, select: { id: true } });
  return NextResponse.json({ available: !existing });
}
