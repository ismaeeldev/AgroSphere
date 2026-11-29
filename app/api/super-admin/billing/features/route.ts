import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { badRequest, requirePlatformOwnerStepUp } from "@/lib/billing/owner-route";
import { saveFeatureMatrix } from "@/lib/billing/feature-flags";
import { withErrorHandling } from "@/lib/with-error-handling";

const cell = z.object({
  tier: z.enum(["startup", "standard", "business"]),
  featureKey: z.string().min(1).max(64),
  enabled: z.boolean(),
  numericLimit: z.number().int().nullable(),
  before: z.object({ enabled: z.boolean(), numericLimit: z.number().int().nullable() }),
});
const schema = z.object({ edits: z.array(cell).min(1).max(100) });

async function putHandler(req: NextRequest) {
  const g = await requirePlatformOwnerStepUp(req);
  if ("response" in g) return g.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("The feature matrix edit is malformed.");
  const res = await saveFeatureMatrix(parsed.data.edits, g.actor);
  if (res.ok) return NextResponse.json({ success: true, changed: res.changed, cacheInvalidated: res.cacheInvalidated });
  const status = res.code === "conflict" ? 409 : res.code === "not_found" ? 404 : 400;
  return NextResponse.json(
    { error: res.code === "invalid" ? "invalid_input" : res.code, message: res.errors[0], errors: res.errors, retryable: false },
    { status }
  );
}

export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, putHandler));
