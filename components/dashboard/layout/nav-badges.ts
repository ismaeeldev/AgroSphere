import type { PlanTier, Role } from "@prisma/client";
import type { NavSectionKey } from "@/lib/dashboard-nav";
import { getNotificationItemsShared } from "@/lib/dashboard-notifications";
import type { NotificationKey } from "@/lib/dashboard-notifications-shared";

// Sidebar count badges come ONLY from the existing notification counts (the same real queries the topbar bell shows,
// role/plan gated, computed once per request). No new query, no invented numbers.
const NAV_FOR_NOTIFICATION: Partial<Record<NotificationKey, NavSectionKey>> = {
  pending: "orders",
  lowStock: "products",
  disputes: "finance",
  tickets: "support",
  reviews: "reviews",
  messages: "support-inbox",
};

export type NavBadges = Partial<Record<NavSectionKey, number>>;

export async function loadNavBadges(tenantId: string | undefined, userId: string | undefined, roles: readonly Role[], plan: PlanTier | undefined): Promise<NavBadges> {
  if (!tenantId || !userId) return {};
  try {
    const items = await getNotificationItemsShared(tenantId, userId, roles, plan);
    const out: NavBadges = {};
    for (const i of items) {
      const nav = NAV_FOR_NOTIFICATION[i.key];
      if (nav && i.count > 0) out[nav] = i.count;
    }
    return out;
  } catch {
    return {};
  }
}
