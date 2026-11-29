import { randomUUID } from "node:crypto";
import { cache } from "react";
import type { PlanTier, Role } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { getAiCostUsageForTenant } from "@/lib/ai/cost-budget";
import {
  FINANCE_WIDGET_ROLES,
  ORDER_WIDGET_ROLES,
  OWNER_WIDGET_ROLES,
  PRODUCT_WIDGET_ROLES,
  getLowStockCount,
  getOpenDisputeCount,
  getPendingOrdersCount,
  hasAnyRole,
} from "@/lib/dashboard-home/widgets";
import { AI_CAP_WARN_PERCENT, NOTIFICATION_KEYS, buildItems, type NotificationItem, type NotificationKey } from "@/lib/dashboard-notifications-shared";

// Topbar notifications. Every number is an EXISTING query (Home widgets, support tickets, flagged reviews, customer
// messages, Stripe onboarding flag, AI cost counter); this module only gates by role/plan and adds per-user read state.
// Query caps (14.8): COUNT queries only, no row lists.

/** Which notifications a role/plan may see. Pure; mirrors the nav and Home widget role sets. */
export function notificationKeysFor(roles: readonly Role[], plan: PlanTier | undefined): NotificationKey[] {
  const nav = new Set(getVisibleNavSections([...roles], plan).map((s) => s.key));
  const owner = hasAnyRole(roles, OWNER_WIDGET_ROLES);
  const keys: NotificationKey[] = [];
  if (hasAnyRole(roles, ORDER_WIDGET_ROLES)) keys.push("pending");
  if (hasAnyRole(roles, PRODUCT_WIDGET_ROLES)) keys.push("lowStock");
  if (hasAnyRole(roles, FINANCE_WIDGET_ROLES)) keys.push("disputes");
  if (nav.has("support")) keys.push("tickets");
  if (nav.has("reviews")) keys.push("reviews");
  if (nav.has("support-inbox")) keys.push("messages");
  if (owner) keys.push("payments");
  if (owner && plan === "business") keys.push("aiCap", "aiPaused");
  return keys;
}

async function safe(fn: () => Promise<number>): Promise<number | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadNotificationCounts(
  tenantId: string,
  keys: readonly NotificationKey[],
  deps: { ai?: Parameters<typeof getAiCostUsageForTenant>[1] } = {},
): Promise<Partial<Record<NotificationKey, number>>> {
  const want = new Set(keys);
  const run = async (key: NotificationKey, fn: () => Promise<number>) => [key, want.has(key) ? await safe(fn) : undefined] as const;
  const entries = await Promise.all([
    run("pending", () => getPendingOrdersCount(tenantId)),
    run("lowStock", () => getLowStockCount(tenantId)),
    run("disputes", () => getOpenDisputeCount(tenantId)),
    run("tickets", () => withTenantContext(tenantId, (tx) => tx.supportTicket.count({ where: { tenantId, status: { in: ["open", "in_progress", "reopened"] } } }))),
    run("reviews", () => withTenantContext(tenantId, (tx) => tx.productReview.count({ where: { tenantId, isFlagged: true, hiddenAt: null } }))),
    run("messages", () => withTenantContext(tenantId, (tx) => tx.customerMessage.count({ where: { tenantId, status: "open" } }))),
    run("payments", () =>
      withTenantContext(tenantId, async (tx) => {
        const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { stripeOnboardingComplete: true } });
        return t && !t.stripeOnboardingComplete ? 1 : 0;
      }),
    ),
    run("aiPaused", () =>
      // F-3008: pausing warnings raised in the last 7 days (the same rows the warning e-mail is deduped on).
      withTenantContext(tenantId, (tx) =>
        tx.aiWarningState.count({ where: { tenantId, kind: { in: ["limit_100", "key_invalid", "out_of_credit"] }, createdAt: { gte: new Date(Date.now() - 7 * 864e5) } } }),
      ),
    ),
    run("aiCap", async () => {
      const u = await getAiCostUsageForTenant(tenantId, deps.ai);
      if (!u.available || u.cap <= 0) return 0;
      const pct = Math.round((u.used / u.cap) * 100);
      return pct >= AI_CAP_WARN_PERCENT ? Math.min(100, pct) : 0;
    }),
  ]);
  const out: Partial<Record<NotificationKey, number>> = {};
  for (const [k, v] of entries) if (v !== undefined) out[k] = v;
  return out;
}

export async function getReadMap(tenantId: string, userId: string): Promise<Map<string, string>> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ key: string; fingerprint: string }[]>`SELECT "key", "fingerprint" FROM "NotificationRead" WHERE "tenantId" = ${tenantId} AND "userId" = ${userId}`,
  );
  return new Map(rows.map((r) => [r.key, r.fingerprint]));
}

/** Upsert read markers. Unknown keys are ignored; at most one row per (user, key). */
export async function markNotificationsRead(tenantId: string, userId: string, entries: { key: string; fingerprint: string }[]): Promise<number> {
  const valid = entries.filter((e) => (NOTIFICATION_KEYS as readonly string[]).includes(e.key) && e.fingerprint.length > 0 && e.fingerprint.length <= 20).slice(0, NOTIFICATION_KEYS.length);
  if (valid.length === 0) return 0;
  await withTenantContext(tenantId, async (tx) => {
    for (const e of valid) {
      await tx.$executeRaw`
        INSERT INTO "NotificationRead" ("id", "tenantId", "userId", "key", "fingerprint", "readAt")
        VALUES (${randomUUID()}, ${tenantId}, ${userId}, ${e.key}, ${e.fingerprint}, now())
        ON CONFLICT ("userId", "key") DO UPDATE SET "fingerprint" = EXCLUDED."fingerprint", "readAt" = now()`;
    }
  });
  return valid.length;
}

export async function getNotificationItems(tenantId: string, userId: string, roles: readonly Role[], plan: PlanTier | undefined): Promise<NotificationItem[]> {
  const keys = notificationKeysFor(roles, plan);
  if (keys.length === 0) return [];
  const [counts, reads] = await Promise.all([loadNotificationCounts(tenantId, keys), getReadMap(tenantId, userId).catch(() => new Map<string, string>())]);
  return buildItems(counts, reads);
}

// The topbar bell AND the sidebar count badges read the same numbers: one per-request computation (React cache, keyed by
// primitives) so the shell never runs the count queries twice.
const cachedNotificationItems = cache((tenantId: string, userId: string, rolesKey: string, plan: string) =>
  getNotificationItems(tenantId, userId, (rolesKey ? rolesKey.split(",") : []) as Role[], (plan || undefined) as PlanTier | undefined),
);
export function getNotificationItemsShared(tenantId: string, userId: string, roles: readonly Role[], plan: PlanTier | undefined): Promise<NotificationItem[]> {
  return cachedNotificationItems(tenantId, userId, [...roles].sort().join(","), plan ?? "");
}
