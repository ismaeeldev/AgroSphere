import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { parseThemeInput, readTheme, saveTheme } from "@/lib/cms/theme-service";

// Module 9.6 (SRS 3.10.1) - Brand/Theme read + save. Roles: tenant_owner / tenant_admin / content_manager.
export async function GET(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json(await readTheme(guard.tenantId));
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = await req.json().catch(() => null);
  const parsed = parseThemeInput(body);
  // Invalid hex is REJECTED (400 + per-field message); a low-contrast but valid color is NOT blocked.
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  const theme = await saveTheme(guard.tenantId, parsed.theme);
  return NextResponse.json({ theme });
}

export const PUT = withCsrfCheck(tenantSubdomainFromRequest, put);
