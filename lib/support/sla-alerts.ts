import { withPlatformContext } from "@/lib/auth-db";
import { escapeHtml } from "@/lib/resend";
import { PLATFORM_INBOX, sendBestEffort, type MailFn } from "./notify";
import { singleLine } from "./shared";

// Super Admin audit C - SLA-breach alerting. Run on a schedule: every open ticket past slaBreachAt that has not been alerted for its
// CURRENT deadline gets one summary email to the assignee-less platform inbox (one digest per run, never one mail per ticket), then
// slaAlertedAt is stamped so the next run is silent. A reopen sets a new deadline and clears slaAlertedAt (staff-service / tenant-service).
export interface SlaAlertResult { breached: number; alerted: boolean }

export async function runSlaBreachAlerts(opts: { mail?: MailFn; now?: Date; onlyIds?: string[] } = {}): Promise<SlaAlertResult> {
  const now = opts.now ?? new Date();
  const rows = await withPlatformContext((tx) =>
    tx.supportTicket.findMany({
      where: { slaBreachAt: { lt: now }, slaAlertedAt: null, firstResponseAt: null, status: { notIn: ["resolved", "closed"] }, ...(opts.onlyIds ? { id: { in: opts.onlyIds } } : {}) },
      orderBy: [{ slaBreachAt: "asc" }, { id: "asc" }],
      take: 50,
      select: { id: true, subject: true, priority: true, slaBreachAt: true, tenant: { select: { name: true } } },
    }),
  );
  if (rows.length === 0) return { breached: 0, alerted: false };
  const list = rows
    .map((r) => `<li>${r.priority === "priority" ? "<strong>PRIORITY</strong> " : ""}${escapeHtml(r.tenant?.name ?? "Pre-sales")}: ${escapeHtml(r.subject)} (due ${r.slaBreachAt?.toISOString().slice(0, 16).replace("T", " ")} UTC)</li>`)
    .join("");
  const sent = await sendBestEffort(opts.mail, PLATFORM_INBOX(), {
    subject: singleLine(`SLA breached on ${rows.length} support ticket${rows.length === 1 ? "" : "s"}`),
    html: `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>Support SLA breached</h2><ul>${list}</ul><p>Open the Super Admin support queue (filter: SLA breached).</p></div>`,
  });
  // Stamp only after a successful send, so a mail outage is retried on the next run instead of silently swallowed.
  if (sent) {
    await withPlatformContext((tx) =>
      tx.supportTicket.updateMany({ where: { id: { in: rows.map((r) => r.id) }, slaAlertedAt: null }, data: { slaAlertedAt: now } }),
    );
  }
  return { breached: rows.length, alerted: sent };
}
