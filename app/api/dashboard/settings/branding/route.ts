import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { parseThemeInput, readTheme, saveTheme } from "@/lib/cms/theme-service";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";
import { StaleEditError, STALE_EDIT_MESSAGE } from "@/lib/cms/concurrency";

// Module 9.6 (SRS 3.10.1) - Brand/Theme read + save. Roles: tenant_owner / tenant_admin / content_manager.
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json(await readTheme(guard.tenantId));
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const rawBody = await req.json().catch(() => null);
  // A key that is ABSENT keeps the stored logo / favicon (only an explicit null or "" removes it), so a client that sends just colours and a font cannot delete the logo.
  let body = rawBody;
  if (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)) {
    const current = await readTheme(guard.tenantId);
    body = { ...(rawBody as Record<string, unknown>) };
    for (const k of ["logoUrl", "faviconUrl"] as const) if (!(k in (body as Record<string, unknown>))) (body as Record<string, unknown>)[k] = current.theme[k];
  }
  const parsed = parseThemeInput(body, guard.tenantId);
  // Invalid hex is REJECTED (400 + per-field message); a low-contrast but valid color is NOT blocked.
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  let saved: Awaited<ReturnType<typeof saveTheme>>;
  try {
    saved = await saveTheme(guard.tenantId, parsed.theme, (rawBody as { expectedVersion?: unknown } | null)?.expectedVersion);
  } catch (err) {
    if (err instanceof StaleEditError) return cmsApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  const theme = saved.theme;
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_THEME_UPDATED, "Tenant", guard.tenantId, { fontFamily: theme.fontFamily });
  return NextResponse.json({ theme, version: saved.version });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

export const GET = withErrorHandling(GETImpl);
