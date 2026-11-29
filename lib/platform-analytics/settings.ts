import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { DORMANT_LIMITS } from "./shared";

// Module 13.2 - dormant-tenant rule, stored on the PlatformSettings singleton (created by 13.1; field names fixed by the 13.2/13.3
// specs). The dashboard reads it live on every (uncached-key) render; the cache key for the dormant widget includes the values so
// an edit takes effect on the very next load. Read/write use the standard client - never the BYPASSRLS one.

export const DEFAULT_DORMANT = { threshold: 3, windowDays: 30 } as const;
export interface DormantRule { threshold: number; windowDays: number }

export async function getDormantRule(): Promise<DormantRule> {
  const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" }, select: { dormantOrderThreshold: true, dormantWindowDays: true } });
  return { threshold: row?.dormantOrderThreshold ?? DEFAULT_DORMANT.threshold, windowDays: row?.dormantWindowDays ?? DEFAULT_DORMANT.windowDays };
}

export function validateDormantRule(v: unknown): DormantRule | null {
  if (!v || typeof v !== "object") return null;
  const { threshold, windowDays } = v as Record<string, unknown>;
  if (!Number.isInteger(threshold) || !Number.isInteger(windowDays)) return null;
  const t = threshold as number, w = windowDays as number;
  if (t < DORMANT_LIMITS.thresholdMin || t > DORMANT_LIMITS.thresholdMax || w < DORMANT_LIMITS.windowMin || w > DORMANT_LIMITS.windowMax) return null;
  return { threshold: t, windowDays: w };
}

export async function setDormantRule(rule: DormantRule, actor: { id: string | null; name: string }): Promise<{ before: DormantRule; after: DormantRule }> {
  if (!validateDormantRule(rule)) throw new RangeError("dormant_rule_out_of_range");
  return withPlatformContext(async (tx) => {
    const cur = await tx.platformSettings.upsert({ where: { id: "singleton" }, create: { id: "singleton" }, update: {} });
    await tx.platformSettings.update({ where: { id: "singleton" }, data: { dormantOrderThreshold: rule.threshold, dormantWindowDays: rule.windowDays } });
    const before = { threshold: cur.dormantOrderThreshold, windowDays: cur.dormantWindowDays };
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.DORMANT_RULE_EDITED,
        targetType: "PlatformSettings",
        targetId: "singleton",
        metadata: {
          before: { threshold: before.threshold, windowDays: before.windowDays },
          after: { threshold: rule.threshold, windowDays: rule.windowDays },
        },
      },
    });
    return { before, after: rule };
  });
}
