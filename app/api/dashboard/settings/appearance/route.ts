import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, recordSettingsAudit } from "@/lib/cms/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { expandHex } from "@/lib/theme/contrast";
import { isHexColor } from "@/lib/cms/shared";
import { withTenantContext } from "@/lib/auth-db";
import { guardAppearanceRoute } from "@/lib/theme/dashboard-theme-route-guard";
import { invalidateDashboardThemeCache, readDashboardThemeRow } from "@/lib/theme/dashboard-theme";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 9.7 - Dashboard theme read + save. One PATCH takes all three fields (hex, or null = "Match my
// Storefront color") and writes them in a single upsert. Invalid hex -> 400; low contrast is never blocked.
const KEYS = ["primaryColor", "secondaryColor", "accentColor"] as const;

async function GETImpl(req: NextRequest) {
  const guard = await guardAppearanceRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ theme: await readDashboardThemeRow(guard.tenantId) });
}

async function patch(req: NextRequest) {
  const guard = await guardAppearanceRoute(req);
  if (!guard.ok) return guard.response;
  const body = await req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return cmsApiError(400, "validation_error", "Send the three color fields.");
  }
  const raw = body as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const data: Record<(typeof KEYS)[number], string | null> = { primaryColor: null, secondaryColor: null, accentColor: null };
  for (const k of Object.keys(raw)) if (!(KEYS as readonly string[]).includes(k)) errors[k] = "Unknown field.";
  for (const k of KEYS) {
    const v = raw[k];
    if (v === null) data[k] = null;
    else if (isHexColor(v)) data[k] = expandHex(v).toUpperCase();
    else errors[k] = v === undefined ? "Required (a hex code, or null to match the Storefront)." : "Invalid hex code";
  }
  if (Object.keys(errors).length > 0) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: errors });
  const { tenantId } = guard;
  const sel = { primaryColor: true, secondaryColor: true, accentColor: true } as const;
  const run = () =>
    withTenantContext(tenantId, (tx) => tx.dashboardTheme.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data, select: sel }));
  let row;
  try {
    row = await run();
  } catch (err) {
    // Two first-ever saves racing: the loser hits the tenantId unique index; the retry takes the update path.
    if ((err as { code?: string })?.code !== "P2002") throw err;
    row = await run();
  }
  invalidateDashboardThemeCache(tenantId);
  await recordSettingsAudit(tenantId, guard.actor, AUDIT_ACTIONS.DASHBOARD_THEME_UPDATED, "Tenant", tenantId, { customized: Object.values(data).some((v) => v !== null) });
  return NextResponse.json({ theme: row });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patch));

export const GET = withErrorHandling(GETImpl);
