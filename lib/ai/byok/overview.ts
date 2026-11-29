// Read model for the company AI page (R-32, R-33): keys, settings, ledger usage, limit headroom and (trial tenants) counts only.
import { byokEnforced } from "@/lib/ai/keys";
import { CHAT_MODELS, DEFAULT_CHAT_MODEL } from "./models";
import { listKeyStatuses } from "./key-service";
import { getUsageSummary } from "./ledger";
import { getTenantAiSettings } from "./tenant-settings";
import { getTrialSettings } from "./trial-settings";
import { masterKeyHealthy } from "./key-crypto";
import { nextWeekResetUtc, tzDayKey, tzMonthKey, weekStartUtc } from "./windows";

export interface LimitBar {
  kind: "messages" | "spend";
  window: "day" | "month";
  used: number;
  limit: number;
  percent: number;
  state: "ok" | "warn" | "reached";
}
export function limitState(used: number, limit: number): LimitBar["state"] {
  if (limit <= 0) return "reached";
  const p = (used / limit) * 100;
  return p >= 100 ? "reached" : p >= 80 ? "warn" : "ok";
}

export async function buildOverview(tenantId: string, canWrite: boolean, now = new Date()) {
  const { prisma } = await import("@/lib/prisma");
  const { normalizeTimeZone } = await import("@/lib/tz");
  const tz = normalizeTimeZone((await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }))?.timezone);
  const [keys, settings, usage] = await Promise.all([listKeyStatuses(tenantId), getTenantAiSettings(tenantId), getUsageSummary(tenantId, tz, now)]);
  const openaiOwn = keys.find((k) => k.provider === "openai")?.connected ?? false;
  const enforced = byokEnforced();

  // Headroom is shown ONLY against the company's own limits, from the ledger (calls = chat/tools rows are messages' paid calls).
  const bars: LimitBar[] = [];
  const day = tzDayKey(now, tz);
  const month = tzMonthKey(now, tz);
  const add = (kind: LimitBar["kind"], window: LimitBar["window"], used: number, lim: number | null) => {
    if (lim === null) return;
    bars.push({ kind, window, used, limit: lim, percent: lim > 0 ? Math.min(100, Math.round((used / lim) * 100)) : 100, state: limitState(used, lim) });
  };
  add("spend", "day", usage.today.costMicro, settings.dailySpendMicro);
  add("spend", "month", usage.month.costMicro, settings.monthlySpendMicro);
  add("messages", "day", usage.messages.today, settings.dailyMessages);
  add("messages", "month", usage.messages.month, settings.monthlyMessages);

  let trial: null | { weeklyUsed: number; weeklyLimit: number; resetsAt: string; diagnosesUsed: number; diagnosesLimit: number; killSwitch: boolean } = null;
  // R-30: during the transition window an existing Business company keeps the current platform daily cap (no trial counts yet).
  const ts = enforced && !openaiOwn ? await getTrialSettings() : null;
  const transitionEndsAt = ts?.transitionAt && ts.transitionAt > now ? ts.transitionAt.toISOString() : null;
  if (enforced && !openaiOwn && !transitionEndsAt) {
    const t = ts ?? (await getTrialSettings());
    const { withTenantContext } = await import("@/lib/auth-db");
    const wk = weekStartUtc(now);
    const [weekly, diag] = await withTenantContext(tenantId, async (tx) => [
      await tx.aiUsageEvent.count({ where: { tenantId, keySource: "trial", feature: { in: ["chat", "tools"] }, createdAt: { gte: wk } } }),
      await tx.tenantAiTrialUsage.findUnique({ where: { tenantId }, select: { diagnosesUsed: true } }),
    ] as const);
    trial = { weeklyUsed: Math.min(weekly, t.weeklyMessages), weeklyLimit: t.weeklyMessages, resetsAt: nextWeekResetUtc(now).toISOString(), diagnosesUsed: diag?.diagnosesUsed ?? 0, diagnosesLimit: t.lifetimeDiagnoses, killSwitch: t.killSwitch };
  }
  return {
    flagOn: enforced,
    transitionEndsAt,
    canWrite,
    masterKeyHealthy: masterKeyHealthy(),
    timezone: tz,
    keys,
    settings: {
      chatModel: settings.chatModel ?? DEFAULT_CHAT_MODEL,
      fallbackEnabled: settings.fallbackEnabled,
      dailyMessages: settings.dailyMessages,
      monthlyMessages: settings.monthlyMessages,
      dailySpendUsd: settings.dailySpendMicro === null ? null : settings.dailySpendMicro / 1_000_000,
      monthlySpendUsd: settings.monthlySpendMicro === null ? null : settings.monthlySpendMicro / 1_000_000,
      maxOutputTokens: settings.maxOutputTokens,
      perVisitorPerHour: settings.perVisitorPerHour,
    },
    models: CHAT_MODELS,
    usage: { ...usage, windows: { day, month } },
    bars,
    trial,
    // trial tenants see counts only, never dollars (R-33)
    showCost: !trial && !transitionEndsAt,
  };
}
