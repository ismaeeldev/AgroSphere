import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { badRequest, requirePlatformOwner, requirePlatformOwnerStepUp } from "@/lib/billing/owner-route";
import { countGrandfathered, setPlanListPrice } from "@/lib/billing/settings";
import { inngest } from "@/lib/inngest/client";
import { withErrorHandling } from "@/lib/with-error-handling";
import { publishMarketingChange } from "@/lib/marketing-cache";

const tierSchema = z.enum(["startup", "standard", "business"]);
const schema = z.object({ listPriceMinor: z.number().int(), expectedBeforeMinor: z.number().int() });
type Ctx = { params: Promise<{ tier: string }> };

// GET ?priceMinor=N -> how many tenants stay at their old locked price if the list price becomes N (the grandfathering Alert).
async function GETImpl(req: NextRequest, ctx: Ctx) {
  const g = await requirePlatformOwner();
  if ("response" in g) return g.response;
  const tier = tierSchema.safeParse((await ctx.params).tier);
  const minor = Number(req.nextUrl.searchParams.get("priceMinor"));
  if (!tier.success || !Number.isInteger(minor)) return badRequest("A valid tier and priceMinor are required.");
  return NextResponse.json({ grandfathered: await countGrandfathered(tier.data, minor) });
}

async function putHandler(req: NextRequest, ...args: unknown[]) {
  const g = await requirePlatformOwnerStepUp(req);
  if ("response" in g) return g.response;
  const tier = tierSchema.safeParse((await (args[0] as Ctx).params).tier);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!tier.success || !parsed.success) return badRequest("A valid tier and price are required.");
  const res = await setPlanListPrice(tier.data, parsed.data.listPriceMinor, parsed.data.expectedBeforeMinor, g.actor);
  if (!res.ok) {
    const status = res.code === "conflict" ? 409 : res.code === "not_found" ? 404 : 400;
    return NextResponse.json(
      { error: res.code, message: res.code === "conflict" ? "The price was changed by someone else. Reload and try again." : "That price is not valid or is unchanged.", retryable: false },
      { status }
    );
  }
  // The public pricing page and home teaser are statically prerendered and read Plan.listPrice: without this the edit never shows (SRS 1.4).
  for (const path of ["/pricing", "/", "/marketing-preview"]) { try { revalidatePath(path); } catch { /* best effort */ } }
  await publishMarketingChange(); // F-005: other server instances drop their cached pricing within ~2 s
  // Tell grandfathered tenants (Resend, via Inngest) their price is unchanged for now. Best effort: the price edit is already committed.
  await inngest
    .send({ id: `plan-price:${tier.data}:${res.before}:${res.after}`, name: "billing/plan-price-changed.v1", data: { tier: tier.data, beforeMinor: res.before, afterMinor: res.after } })
    .catch((e) => console.error("[plan-price] notify enqueue failed:", e));
  return NextResponse.json({ success: true, ...res });
}

export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, putHandler));

export const GET = withErrorHandling(GETImpl);
