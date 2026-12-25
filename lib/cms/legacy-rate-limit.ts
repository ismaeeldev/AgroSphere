import { NextResponse } from "next/server";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";

// 17.14 L1: generous per-user limit for the classic (9.6) editor routes section / order / publish / revert: ratelimit:m9-content-<verb>:{tenantId}:{userId}.
// Normal editing is a few requests a minute; these values never trip a human. Fails to a per-process counter (never open).
const LIMITS = { section: 120, order: 60, publish: 60, revert: 60 } as const;
export async function checkLegacyContentRateLimit(verb: keyof typeof LIMITS, tenantId: string, userId: string): Promise<NextResponse | null> {
  const r = await limit({ prefix: `ratelimit:m9-content-${verb}`, key: `${tenantId}:${userId}`, limit: LIMITS[verb], windowSec: 60, onError: "memory", logTag: `m9-content-${verb}` });
  return r.success ? null : (rateLimitedResponse(r.retryAfterSeconds, "Too many requests. Wait a moment and try again.") as NextResponse);
}
