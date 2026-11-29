import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { parseThemeInput, readTheme, saveTheme } from "@/lib/cms/theme-service";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 9.6 (SRS 3.10.1) - Brand/Theme read + save. Roles: tenant_owner / tenant_admin / content_manager.
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json(await readTheme(guard.tenantId));
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = await req.json().catch(() => null);
  const parsed = parseThemeInput(body, guard.tenantId);
  // Invalid hex is REJECTED (400 + per-field message); a low-contrast but valid color is NOT blocked.
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  const theme = await saveTheme(guard.tenantId, parsed.theme);
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_THEME_UPDATED, "Tenant", guard.tenantId, { fontFamily: theme.fontFamily });
  return NextResponse.json({ theme });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

export const GET = withErrorHandling(GETImpl);
