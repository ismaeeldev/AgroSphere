import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { usagePeriod, daysUntilReset } from "@/lib/billing/period";
import { getFeatureFlag } from "@/lib/billing/feature-flags";

// Audit C-008: the Feature Matrix limit `ai-chat-messages` ("AI chat messages per billing month, blank = no cap") was shown on the billing usage
// page (lib/billing/metering.ts) but never enforced. SRS 2.3.2: AI usage counters are monthly on the billing-cycle anniversary and "feed plan-limit
// enforcement". This counts the SAME thing the usage page counts (visitor 'user' messages in the current billing period) so the page and the
// gate can never disagree.

import { CHAT_MONTHLY_CAP_MESSAGE } from "./constants";
export { CHAT_MONTHLY_CAP_MESSAGE };

export interface ChatCapState {
  allowed: boolean;
  used: number;
  cap: number | null;
  resetsInDays: number;
}

export interface ChatCapDeps {
  loadTenant(tenantId: string): Promise<{ plan: import("@prisma/client").PlanTier; billingAnniversary: Date | null; priceLockedAt: Date | null; createdAt: Date } | null>;
  loadCap(plan: import("@prisma/client").PlanTier): Promise<number | null>;
  countUsed(tenantId: string, start: Date, end: Date): Promise<number>;
  now(): Date;
}

export const defaultChatCapDeps: ChatCapDeps = {
  loadTenant: (id) => prisma.tenant.findUnique({ where: { id }, select: { plan: true, billingAnniversary: true, priceLockedAt: true, createdAt: true } }),
  loadCap: async (plan) => (await getFeatureFlag(plan, "ai-chat-messages"))?.numericLimit ?? null,
  countUsed: (tenantId, start, end) =>
    withTenantContext(tenantId, async (tx) => {
      const rows = await tx.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM "ChatMessage" m JOIN "ChatSession" s ON s."id" = m."chatSessionId"
        WHERE s."tenantId" = ${tenantId} AND m."role" = 'user' AND m."createdAt" >= ${start}::timestamp AND m."createdAt" < ${end}::timestamp`;
      return rows[0]?.n ?? 0;
    }),
  now: () => new Date(),
};

/** Read-only check run BEFORE any paid call. No cap (null) or unknown tenant -> allowed (the daily cost cap still applies). */
export async function checkChatMonthlyCap(tenantId: string, deps: ChatCapDeps = defaultChatCapDeps): Promise<ChatCapState> {
  const t = await deps.loadTenant(tenantId);
  if (!t) return { allowed: true, used: 0, cap: null, resetsInDays: 0 };
  const cap = await deps.loadCap(t.plan);
  if (cap === null) return { allowed: true, used: 0, cap: null, resetsInDays: 0 };
  const now = deps.now();
  const period = usagePeriod(t.billingAnniversary ?? t.priceLockedAt ?? t.createdAt, now);
  const used = await deps.countUsed(tenantId, period.start, period.end);
  return { allowed: used < cap, used, cap, resetsInDays: daysUntilReset(period, now) };
}
