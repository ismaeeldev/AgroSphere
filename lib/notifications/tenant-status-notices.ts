import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { platformInbox } from "@/lib/notifications/platform-inbox";

// F-602: a manual suspension or reactivation must reach the owner by email: the reason, what it means, how to appeal, and (on return) that the store is back.
export type SuspensionReason = "billing" | "policy_violation" | "other";

export function suspensionNoticeEmail(p: { tenantName: string; reason: SuspensionReason; detail: string | null; contact: string | null }): { subject: string; html: string } {
  const why =
    p.reason === "billing"
      ? "because of a billing problem with your AgroSphere subscription"
      : p.reason === "policy_violation"
        ? "because we believe it breaks the AgroSphere terms or acceptable-use rules"
        : `for this reason: ${escapeHtml(p.detail ?? "not specified")}`;
  return {
    subject: `Your AgroSphere store ${p.tenantName} has been suspended`,
    html:
      `<p>Hello,</p><p>Your store <strong>${escapeHtml(p.tenantName)}</strong> has been suspended ${why}. While it is suspended your customers see an unavailable page and your dashboard is limited to what you need to resolve this.</p>` +
      (p.reason === "policy_violation" && p.detail ? `<p>Details from our team: ${escapeHtml(p.detail)}</p>` : "") +
      `<p>If you think this is a mistake, or you have fixed the problem, reply to this email${p.contact ? ` or write to ${escapeHtml(p.contact)}` : ""} and tell us what you did: we review every reply and will tell you the outcome.</p>`,
  };
}

export function reactivationNoticeEmail(p: { tenantName: string }): { subject: string; html: string } {
  return {
    subject: `Your AgroSphere store ${p.tenantName} is back online`,
    html: `<p>Hello,</p><p>Good news: your store <strong>${escapeHtml(p.tenantName)}</strong> is active again and your customers can shop as before. Thank you for sorting this out with us.</p>`,
  };
}

export async function sendSuspensionNotice(p: { to: string; tenantName: string; reason: SuspensionReason; detail: string | null }): Promise<void> {
  await sendEmailOrThrow({ to: p.to, ...suspensionNoticeEmail({ tenantName: p.tenantName, reason: p.reason, detail: p.detail, contact: platformInbox() }) });
}
export async function sendReactivationNotice(p: { to: string; tenantName: string }): Promise<void> {
  await sendEmailOrThrow({ to: p.to, ...reactivationNoticeEmail({ tenantName: p.tenantName }) });
}
