import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { listPageConfigs, parseSeoInput, saveSeo } from "@/lib/cms/theme-service";
import { isPageKey } from "@/lib/cms/shared";

// SRS 3.10.4 - writes metaTitle / metaDescription / ogImage to the SAME PageConfig row the visibility toggles use.
export async function GET(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ pages: await listPageConfigs(guard.tenantId) });
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKey(body.pageKey)) return cmsApiError(400, "invalid_input", "Unknown page.");
  const parsed = parseSeoInput(body);
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  const dto = await saveSeo(guard.tenantId, body.pageKey, { metaTitle: parsed.metaTitle, metaDescription: parsed.metaDescription, ogImage: parsed.ogImage });
  return NextResponse.json({ page: dto });
}

export const PUT = withCsrfCheck(tenantSubdomainFromRequest, put);
