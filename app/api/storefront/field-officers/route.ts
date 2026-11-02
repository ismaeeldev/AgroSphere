import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { checkNearbyRateLimit, nearbyClientIp, RATE_LIMIT_MESSAGES } from "@/lib/nearby-help/rate-limit";
import type { NearbyOfficer } from "@/lib/nearby-help/shared";

// GET /api/storefront/field-officers - Module 10.3 map data. Tenant comes ONLY from the request's
// subdomain. Query: OfficerTenantListing JOIN Officer WHERE tenantId = current AND isActive = true.
// The response never contains phone / whatsapp / platformVerified (contact is revealed per listing).
const NO_STORE = { "Cache-Control": "private, no-store" };

async function handle(req: NextRequest): Promise<NextResponse> {
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "no_tenant" || gate.state === "hidden") {
    return NextResponse.json({ error: "not_found", message: "Not found.", retryable: false }, { status: 404 });
  }
  if (gate.state === "locked") {
    return NextResponse.json(
      { error: "feature_unavailable", message: "This feature isn't available on this store.", retryable: false },
      { status: 403 }
    );
  }
  const rl = await checkNearbyRateLimit("map", gate.tenantId, nearbyClientIp(req.headers));
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "rate_limited", scope: "map", message: RATE_LIMIT_MESSAGES.map, retryable: true, retryAfter: rl.retryAfterSeconds },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const rows = await withTenantContext(gate.tenantId, (tx) =>
    tx.officerTenantListing.findMany({
      where: { tenantId: gate.tenantId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, role: true, lat: true, lng: true, availability: true, isVerified: true, rating: true, reviewsCount: true,
        officer: { select: { name: true, image: true, experience: true, specializations: true, phone: true, whatsapp: true } },
      },
    })
  );
  const officers: NearbyOfficer[] = rows.map((r) => ({
    id: r.id,
    name: r.officer.name,
    image: r.officer.image,
    role: r.role,
    experience: r.officer.experience,
    specializations: r.officer.specializations,
    lat: r.lat,
    lng: r.lng,
    availability: r.availability,
    isVerified: r.isVerified,
    rating: Number(r.rating),
    reviewsCount: r.reviewsCount,
    hasPhone: !!r.officer.phone,
    hasWhatsapp: !!r.officer.whatsapp,
  }));
  return NextResponse.json(
    { officers, tenantName: gate.tenantName, supportEmail: gate.supportEmail },
    { headers: NO_STORE }
  );
}

// A pool/transaction timeout under load must surface as a retryable 503 (the client auto-retries), never a bare 500.
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    return await handle(req);
  } catch (err) {
    console.error("[nearby-help] map data failed", err);
    return NextResponse.json(
      { error: "temporarily_unavailable", message: "Couldn't load field officers. Please try again.", retryable: true },
      { status: 503, headers: { ...NO_STORE, "Retry-After": "2" } }
    );
  }
}
