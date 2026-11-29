import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { badRequest, requirePlatformOwner, requirePlatformOwnerStepUp } from "@/lib/billing/owner-route";
import { getGraceImpact, getGracePeriodDays, MAX_GRACE_DAYS, MIN_GRACE_DAYS, setGracePeriodDays } from "@/lib/billing/settings";
import { withErrorHandling } from "@/lib/with-error-handling";

const schema = z.object({ days: z.number().int().min(MIN_GRACE_DAYS).max(MAX_GRACE_DAYS) });

// GET ?days=N -> current value + how many tenants are mid-grace and how many a value of N would suspend.
async function GETImpl(req: NextRequest) {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  const current = await getGracePeriodDays();
  const asked = Number(req.nextUrl.searchParams.get("days") ?? current);
  const days = Number.isInteger(asked) && asked >= MIN_GRACE_DAYS && asked <= MAX_GRACE_DAYS ? asked : current;
  return NextResponse.json({ current, impact: await getGraceImpact(days), days });
}

async function putHandler(req: NextRequest) {
  const g = await requirePlatformOwnerStepUp(req);
  if ("response" in g) return g.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest(`Grace period must be a whole number of days between ${MIN_GRACE_DAYS} and ${MAX_GRACE_DAYS}.`);
  const res = await setGracePeriodDays(parsed.data.days, g.actor);
  return NextResponse.json({ success: true, ...res });
}

export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, putHandler));

export const GET = withErrorHandling(GETImpl);
