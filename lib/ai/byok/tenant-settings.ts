// Per-tenant AI settings read (model, output cap, fallback). Cached 30 s in process; invalidated on save.
export interface TenantAiSettingsView {
  chatModel: string | null;
  fallbackEnabled: boolean;
  fallbackAcknowledgedAt: Date | null;
  dailyMessages: number | null;
  monthlyMessages: number | null;
  dailySpendMicro: number | null;
  monthlySpendMicro: number | null;
  maxOutputTokens: number;
  perVisitorPerHour: number | null;
}
export const TENANT_AI_DEFAULTS: TenantAiSettingsView = {
  chatModel: null,
  fallbackEnabled: false,
  fallbackAcknowledgedAt: null,
  dailyMessages: null,
  monthlyMessages: null,
  dailySpendMicro: null,
  monthlySpendMicro: null,
  maxOutputTokens: 1000,
  perVisitorPerHour: null,
};
const cache = new Map<string, { v: TenantAiSettingsView; at: number }>();
export const invalidateTenantAiSettings = (tenantId: string): void => void cache.delete(tenantId);

export async function getTenantAiSettings(tenantId: string): Promise<TenantAiSettingsView> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  const { withTenantContext } = await import("@/lib/auth-db");
  const r = await withTenantContext(tenantId, (tx) => tx.tenantAiSettings.findUnique({ where: { tenantId } }));
  const v: TenantAiSettingsView = r
    ? {
        chatModel: r.chatModel,
        fallbackEnabled: r.fallbackEnabled,
        fallbackAcknowledgedAt: r.fallbackAcknowledgedAt,
        dailyMessages: r.dailyMessages,
        monthlyMessages: r.monthlyMessages,
        dailySpendMicro: r.dailySpendMicro === null ? null : Number(r.dailySpendMicro),
        monthlySpendMicro: r.monthlySpendMicro === null ? null : Number(r.monthlySpendMicro),
        maxOutputTokens: r.maxOutputTokens,
        perVisitorPerHour: r.perVisitorPerHour,
      }
    : TENANT_AI_DEFAULTS;
  cache.set(tenantId, { v, at: Date.now() });
  return v;
}
