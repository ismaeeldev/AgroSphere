import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { applyBrandPreset } from "@/lib/cms/brand-preset-service";
import { parsePresetInput } from "@/lib/theme/brand-presets";
import { StaleEditError, STALE_EDIT_MESSAGE } from "@/lib/cms/concurrency";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// 17.11 / 17.16 s11: apply a palette and/or font pair (closed enums) through the existing theme service. Same roles as the Brand form.
async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const rl = await limit({ prefix: "ratelimit:m17-brand-preset", key: `${guard.tenantId}:${guard.userId}`, limit: 30, windowSec: 60, onError: "memory", logTag: "m17-brand-preset" });
  if (!rl.success) {
    const res = cmsApiError(429, "rate_limited", "Too many changes. Wait a moment and try again.");
    res.headers.set("Retry-After", String(Math.max(1, Math.ceil(rl.retryAfterSeconds))));
    return res;
  }
  const parsed = parsePresetInput(await req.json().catch(() => null));
  if (!parsed.ok) return cmsApiError(400, "validation_error", parsed.message, { field: parsed.field });
  try {
    const r = await applyBrandPreset(guard.tenantId, parsed);
    if (!r.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: r.errors });
    await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_THEME_UPDATED, "Tenant", guard.tenantId, { fontFamily: r.theme.fontFamily, preset: [parsed.palette?.id as string | undefined, parsed.fontPair?.id as string | undefined].filter((x): x is string => !!x) });
    return NextResponse.json({ theme: r.theme, version: r.version, warnings: r.warnings });
  } catch (err) {
    if (err instanceof StaleEditError) return cmsApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
