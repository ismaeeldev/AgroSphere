import type { PlanTier, Role } from "@prisma/client";
import { getNotificationItemsShared } from "@/lib/dashboard-notifications";
import { NotificationsMenu } from "./NotificationsMenu";

/** Streams inside a Suspense boundary in the topbar, so the shell never waits on the count queries. */
export async function DashboardNotifications({ tenantId, userId, roles, plan }: { tenantId: string; userId: string; roles: Role[]; plan: PlanTier | undefined }) {
  let items: Awaited<ReturnType<typeof getNotificationItemsShared>> = [];
  try {
    items = await getNotificationItemsShared(tenantId, userId, roles, plan);
  } catch {
    items = [];
  }
  return <NotificationsMenu items={items} />;
}
