import { withPlatformContext } from "@/lib/auth-db";
import { getJobHealth, jobStatus } from "@/lib/job-health";
import { maxGapMs, PLATFORM_JOBS } from "@/lib/platform-system";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { buildNotifications, AT_RISK_MS, type NotificationFeed, type NotificationInput } from "@/lib/platform-notifications-core";

export type { NotificationFeed, PlatformNotification } from "@/lib/platform-notifications-core";

/** Loads real data for the feed. `isOwner` gates the audit source (the audit log is owner-only). Each source fails independently. */
export async function loadNotificationFeed(isOwner: boolean, now = new Date()): Promise<NotificationFeed> {
  const unavailable: string[] = [];
  const settle = async <T,>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await fn(); } catch { unavailable.push(label); return fallback; }
  };
  const [tickets, pending, jobs, chain, inviteFailed] = await Promise.all([
    settle("support tickets", () => withPlatformContext((tx) => tx.supportTicket.findMany({
      where: { status: { notIn: ["resolved", "closed"] }, firstResponseAt: null, slaBreachAt: { not: null, lt: new Date(now.getTime() + AT_RISK_MS) } },
      orderBy: { slaBreachAt: "asc" }, take: 20, select: { id: true, subject: true, slaBreachAt: true, tenant: { select: { name: true } } },
    })).then((rows) => rows.flatMap((r) => (r.slaBreachAt ? [{ id: r.id, subject: r.subject, slaBreachAt: r.slaBreachAt, tenantName: r.tenant?.name ?? null }] : []))), [] as NotificationInput["tickets"]),
    settle("applications", () => withPlatformContext((tx) => tx.tenant.findMany({ where: { status: "pending", pendingSince: { not: null } }, orderBy: { pendingSince: "asc" }, take: 50, select: { id: true, name: true, pendingSince: true } })), [] as NotificationInput["pending"]),
    settle("job health", async () => {
      const rows = await getJobHealth();
      return PLATFORM_JOBS.map((j) => {
        const key = Object.keys(rows).find((k) => k === j.id || k.endsWith("-" + j.id));
        return { id: j.id, area: j.area, status: jobStatus(key ? rows[key] : undefined, maxGapMs(j.schedule), now.getTime()) };
      });
    }, null as NotificationInput["jobs"]),
    isOwner
      ? settle("audit integrity", () => withPlatformContext((tx) => tx.auditLog.findFirst({ where: { action: AUDIT_ACTIONS.AUDIT_CHAIN_BROKEN }, orderBy: { createdAt: "desc" }, select: { createdAt: true } })).then((r) => r?.createdAt ?? null), null as Date | null)
      : Promise.resolve(null),
    settle("invite emails", () => withPlatformContext((tx) => tx.tenant.findMany({ where: { inviteEmailFailedAt: { not: null }, status: "active", deletedAt: null }, orderBy: { inviteEmailFailedAt: "asc" }, take: 20, select: { id: true, name: true } })), [] as { id: string; name: string }[]),
  ]);
  return { items: buildNotifications({ tickets, pending, jobs, chainBrokenAt: chain, inviteFailed }, now), unavailable };
}
