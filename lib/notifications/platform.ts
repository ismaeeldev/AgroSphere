import { platformInbox } from "@/lib/notifications/platform-inbox";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";

// Single platform-owner notification function. Module 4.5's signup submit route originally sent
// its "new tenant application" email to the platform owner as an inline `resend.emails.send()`
// call (no shared function existed) — extracted here during Module 5.2 so the overdue-application
// reminder (SRS 2.2.1b) reuses the SAME send path as a new template variant rather than writing a
// second, parallel Resend call. Any future platform-owner notification adds a variant here.
//
// Placeholder recipient until Module 13.3 builds real platform settings/staff management — same
// "no dedicated config yet" scoping as lib/resend.ts's FROM_ADDRESS.
// F-011: no placeholder recipient in production; empty string when unconfigured (send below refuses to send).
export const PLATFORM_OWNER_NOTIFICATION_EMAIL = platformInbox() ?? "";

/**
 * F-3907: the super-admin review link. Built from PLATFORM_HOST, else admin.<ROOT_DOMAIN>. With neither set (a production mis-config)
 * there is no link at all: the old code fell back to admin.localhost:3000 and mailed a dead link without warning.
 */
export function platformReviewUrl(path: string): string | null {
  const host = process.env.PLATFORM_HOST?.trim() || (process.env.ROOT_DOMAIN?.trim() ? `admin.${process.env.ROOT_DOMAIN.trim()}` : "");
  if (!host) return null;
  const scheme = /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
  return `${scheme}://${host}${path}`;
}

export type PlatformOwnerNotification =
  | {
      type: "new_application";
      companyName: string;
      subdomain: string;
      ownerName: string;
      ownerEmail: string;
      plan: string;
      /** F-3907: the new tenant id, so the mail carries a direct review link. */
      tenantId?: string;
    }
  | {
      type: "overdue_application";
      tenantId: string;
      companyName: string;
      subdomain: string;
      businessDaysPending: number;
    };

export function render(n: PlatformOwnerNotification): { subject: string; html: string } {
  // Every interpolated value here is applicant-supplied (public, unauthenticated signup form) —
  // escaped before it reaches the email's HTML body. Module 4.5's original inline version did not
  // escape these; fixed as part of this extraction.
  switch (n.type) {
    case "new_application": {
      const url = n.tenantId ? platformReviewUrl(`/super-admin/tenants/${encodeURIComponent(n.tenantId)}`) : null;
      return {
        subject: `New tenant application: ${n.companyName}`,
        html:
          `<p>A new tenant application was submitted.</p><ul>` +
          `<li>Company: ${escapeHtml(n.companyName)}</li>` +
          `<li>Subdomain: ${escapeHtml(n.subdomain)}</li>` +
          `<li>Owner: ${escapeHtml(n.ownerName)} (${escapeHtml(n.ownerEmail)})</li>` +
          `<li>Plan: ${escapeHtml(n.plan)}</li></ul>` +
          (url ? `<p><a href="${escapeHtml(url)}">Review this application</a></p>` : ""),
      };
    }
    case "overdue_application": {
      const url = platformReviewUrl(`/super-admin/tenants/${encodeURIComponent(n.tenantId)}`);
      return {
        subject: `Overdue tenant application: ${n.companyName} (${n.businessDaysPending} business days)`,
        html:
          `<p>A tenant application has been pending for <strong>${n.businessDaysPending} business days</strong>, ` +
          `exceeding the 5-business-day review SLA.</p><ul>` +
          `<li>Company: ${escapeHtml(n.companyName)}</li>` +
          `<li>Subdomain: ${escapeHtml(n.subdomain)}</li></ul>` +
          (url ? `<p><a href="${escapeHtml(url)}">Review this application</a></p>` : `<p>Open the super-admin console to review it (PLATFORM_HOST is not configured).</p>`),
      };
    }
  }
}

// Throws on send failure (via sendEmailOrThrow) — callers decide whether a failure is fatal.
export async function notifyPlatformOwner(notification: PlatformOwnerNotification): Promise<void> {
  const { subject, html } = render(notification);
  if (!PLATFORM_OWNER_NOTIFICATION_EMAIL) throw new Error("platform_inbox_not_configured: set PLATFORM_OWNER_NOTIFICATION_EMAIL");
  await sendEmailOrThrow({ to: PLATFORM_OWNER_NOTIFICATION_EMAIL, subject, html });
}
