import { getPendingApplicationAge } from "@/lib/pending-application-age";

// Super Admin notification bell. "Unread" = items that CURRENTLY require action, computed live from real data; there is no stored
// read state and no invented count. A source that cannot be read is reported as unavailable, never as zero.
export type NotificationKind = "sla_breached" | "sla_at_risk" | "application_overdue" | "job_failing" | "job_overdue" | "audit_chain_broken" | "invite_failed";
export interface PlatformNotification { id: string; kind: NotificationKind; title: string; detail: string; href: string; severity: "critical" | "warning" }
export interface NotificationFeed { items: PlatformNotification[]; unavailable: string[] }

export const AT_RISK_MS = 2 * 3_600_000;
const CHAIN_WINDOW_MS = 36 * 3_600_000;

export interface NotificationInput {
  tickets: { id: string; subject: string; slaBreachAt: Date; tenantName: string | null }[];
  pending: { id: string; name: string; pendingSince: Date | null }[];
  /** Pre-resolved job statuses (loader maps JobHealth rows through jobStatus); null = job health unavailable. */
  jobs: { id: string; area: string; status: "never_ran" | "failing" | "stale" | "healthy" }[] | null;
  chainBrokenAt: Date | null;
  /** F-630: approved tenants whose owner-invite email failed and has not been resent. */
  inviteFailed?: { id: string; name: string }[];
}

/** Pure and deterministic: all inputs are injected, including `now`. Exported for tests. */
export function buildNotifications(input: NotificationInput, now = new Date()): PlatformNotification[] {
  const out: PlatformNotification[] = [];
  for (const t of input.tickets) {
    const breached = t.slaBreachAt.getTime() < now.getTime();
    const atRisk = !breached && t.slaBreachAt.getTime() - now.getTime() <= AT_RISK_MS;
    if (!breached && !atRisk) continue;
    out.push({
      id: `ticket:${t.id}`,
      kind: breached ? "sla_breached" : "sla_at_risk",
      title: breached ? "Support SLA breached" : "Support SLA at risk",
      detail: `${t.tenantName ?? "Pre-sales"}: ${t.subject}`,
      href: `/super-admin/support/${encodeURIComponent(t.id)}`,
      severity: breached ? "critical" : "warning",
    });
  }
  for (const p of input.pending) {
    const age = getPendingApplicationAge({ pendingSince: p.pendingSince }, now);
    if (!age.isOverdue) continue;
    out.push({ id: `app:${p.id}`, kind: "application_overdue", title: "Application past 5-business-day SLA", detail: `${p.name}: pending ${age.businessDays} business days`, href: `/super-admin/tenants/${encodeURIComponent(p.id)}`, severity: "warning" });
  }
  if (input.jobs) {
    for (const j of input.jobs) {
      if (j.status === "failing" || j.status === "stale") {
        out.push({ id: `job:${j.id}`, kind: j.status === "failing" ? "job_failing" : "job_overdue", title: j.status === "failing" ? "Background job failing" : "Background job overdue", detail: `${j.id} (${j.area})`, href: "/super-admin/system", severity: j.status === "failing" ? "critical" : "warning" });
      }
    }
  }
  for (const t of input.inviteFailed ?? []) {
    out.push({ id: `invite:${t.id}`, kind: "invite_failed", title: "Owner invite email failed", detail: `${t.name}: the approval went through but the owner never got the invite. Resend it.`, href: `/super-admin/tenants/${encodeURIComponent(t.id)}`, severity: "critical" });
  }
  if (input.chainBrokenAt && now.getTime() - input.chainBrokenAt.getTime() <= CHAIN_WINDOW_MS) {
    out.push({ id: "audit-chain", kind: "audit_chain_broken", title: "Audit log integrity break", detail: "The nightly tamper-evidence check found a mismatch.", href: "/super-admin/audit", severity: "critical" });
  }
  // Critical first, then oldest-first is not tracked; keep stable insertion order within a severity.
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));
}

