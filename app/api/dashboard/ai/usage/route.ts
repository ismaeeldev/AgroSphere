import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { limit } from "@/lib/rate-limit/limit";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { guardAiByokRoute } from "@/lib/ai/byok/route-guard";
import { checkModelOnOwnKey } from "@/lib/ai/byok/key-service";
import { buildOverview } from "@/lib/ai/byok/overview";
import { parseSettingsInput } from "@/lib/ai/byok/settings-input";
import { invalidateTenantAiSettings } from "@/lib/ai/byok/tenant-settings";
import { fieldChanges } from "@/lib/audit/field-changes";

// Company AI overview + settings (model, limits, per-visitor cap, backup provider). GET: owner/admin/finance (read-only).
// PUT: owner only. Impersonation is rejected for every method. Returns ledger-derived numbers only (R-32).
const noStore = { "Cache-Control": "no-store" };
const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, message, retryable: false, ...extra }, { status, headers: noStore });

async function getHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "read");
  if (!g.ok) return g.response;
  return NextResponse.json(await buildOverview(g.tenantId, g.canWrite), { headers: noStore });
}

async function putHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "write");
  if (!g.ok) return g.response;
  // F-3012: every PUT can spend the owner's credit (model check calls the provider), so it is rate limited like the keys route.
  const rl = await limit({ prefix: "ratelimit:ai-settings-put", key: g.tenantId, limit: 10, windowSec: 600, onError: "closed" });
  if (!rl.success) return err(429, "rate_limited", "Too many changes. Please wait a few minutes and try again.", { retryAfterSeconds: rl.retryAfterSeconds });
  const raw: unknown = await req.json().catch(() => null); // not a raw stream read: the CSRF wrapper may already have buffered the body
  const parsed = parseSettingsInput(raw);
  if (!parsed.ok) return err(400, "validation_error", parsed.message, { field: parsed.field });
  const p = parsed.patch;
  if (p.chatModel) {
    const m = await checkModelOnOwnKey(g.tenantId, p.chatModel);
    if (!m.ok) return err(422, "model_unavailable", m.reason === "model_unavailable" ? "Your key cannot use this model. Pick another model or check the key's permissions with your provider." : m.message, { reason: m.reason });
  }
  const { fallbackAcknowledged, ...cols } = p;
  const limitSelect = { dailyMessages: true, monthlyMessages: true, dailySpendMicro: true, monthlySpendMicro: true, maxOutputTokens: true, perVisitorPerHour: true } as const;
  const before = await withTenantContext(g.tenantId, (tx) => tx.tenantAiSettings.findUnique({ where: { tenantId: g.tenantId }, select: { chatModel: true, fallbackEnabled: true, ...limitSelect } }));
  const data = { ...cols, ...(p.fallbackEnabled === true && fallbackAcknowledged ? { fallbackAcknowledgedAt: new Date() } : {}) };
  await withTenantContext(g.tenantId, (tx) => tx.tenantAiSettings.upsert({ where: { tenantId: g.tenantId }, create: { tenantId: g.tenantId, ...data }, update: data }));
  invalidateTenantAiSettings(g.tenantId);
  const log = (action: string, metadata: Record<string, unknown>) =>
    withTenantContext(g.tenantId, (tx) => tx.auditLog.create({ data: { actorUserId: g.actor.id, actorNameSnapshot: g.actor.nameSnapshot, tenantId: g.tenantId, action, targetType: "TenantAiSettings", targetId: g.tenantId, metadata: metadata as never } }));
  if (p.chatModel !== undefined && p.chatModel !== (before?.chatModel ?? null)) await log(AUDIT_ACTIONS.AI_MODEL_CHANGED, { model: p.chatModel });
  if (p.fallbackEnabled !== undefined && p.fallbackEnabled !== (before?.fallbackEnabled ?? false)) await log(AUDIT_ACTIONS.AI_FALLBACK_TOGGLED, { enabled: p.fallbackEnabled });
  const limitFields = ["dailyMessages", "monthlyMessages", "dailySpendMicro", "monthlySpendMicro", "maxOutputTokens", "perVisitorPerHour"] as const;
  const changed = limitFields.filter((f) => p[f] !== undefined);
  // F-3011: before/after values for every changed cap, so a dispute ("who raised the cap from USD 5 to USD 500") can be answered.
  if (changed.length) {
    const after: Record<string, unknown> = {};
    for (const f of changed) after[f] = p[f];
    await log(AUDIT_ACTIONS.AI_LIMITS_CHANGED, { fields: changed, changes: fieldChanges((before ?? {}) as Record<string, unknown>, after) });
  }
  return NextResponse.json(await buildOverview(g.tenantId, g.canWrite), { headers: noStore });
}

export const GET = withErrorHandling(getHandler);
export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));
