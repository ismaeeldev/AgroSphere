// Module 14.3 - platform-staff incident emails. Reuses the SAME Resend mechanism as 8.1/8.5 staff alerts
// (lib/notifications/send-individually -> sendEmailOrThrow, recipients = platform users as in 11.4's realRecipients).
// Distinct subjects/bodies per alert type: synthetic-check failure ("SEV-n: <check> synthetic check failing") vs the
// 11.4 cost anomaly ("AI cost anomaly detected: <tenant>").
import { escapeHtml } from "@/lib/resend";
import { sendIndividually } from "@/lib/notifications/send-individually";

const HOST = process.env.PLATFORM_HOST ?? `admin.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`;
const proto = () => (process.env.NODE_ENV === "production" ? "https" : "http");

export interface StaffAlert {
  subject: string;
  lines: string[];
  incidentId?: string;
}

export function renderStaffAlert(a: StaffAlert): { subject: string; html: string } {
  const link = `${proto()}://${HOST}/super-admin/observability`;
  const html = a.lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("") + `<p><a href="${escapeHtml(link)}">Open observability</a></p>`;
  return { subject: a.subject, html };
}

export async function sendIncidentStaffAlert(
  a: StaffAlert,
  deps: { recipients?: () => Promise<string[]>; send?: (to: string[], s: string, h: string) => Promise<void> } = {},
): Promise<void> {
  const { subject, html } = renderStaffAlert(a);
  const recipients = deps.recipients ?? (await import("@/lib/moderation/pipelines")).realRecipients;
  const to = await recipients();
  await (deps.send ?? sendIndividually)(to, subject, html);
}

/** SRS 5.11.3 tenant escalation: same per-recipient Resend path as every other staff/tenant notice (no third mechanism). */
export async function sendTenantIncidentNotice(
  to: string[],
  n: { severity: string; title: string; summary?: string | null },
  send: (to: string[], s: string, h: string) => Promise<void> = sendIndividually,
): Promise<void> {
  const html = `<p>We are aware of an incident affecting your store: <strong>${escapeHtml(n.title)}</strong>.</p>${n.summary ? `<p>${escapeHtml(n.summary)}</p>` : ""}<p>We will update you as it is resolved.</p>`;
  await send(to, `Service incident: ${n.title}`, html);
}
