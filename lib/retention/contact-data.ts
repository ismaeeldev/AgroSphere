import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";

// F-220: contact-form messages (name, email, free text) and unconfirmed newsletter sign-ups are personal data with no business-record value, so they do
// not live forever: an unconfirmed subscription (the confirmation e-mail was never answered) is deleted after 30 days; a RESOLVED contact message after
// 24 months. Open messages are never touched. Both tables are tenant-scoped (RLS), so the sweep runs one tenant at a time inside withTenantContext.
// Idempotent; runs daily from lib/inngest/functions/contact-data-sweep.ts.
export const PENDING_SUBSCRIBER_DAYS = 30;
export const RESOLVED_MESSAGE_MONTHS = 24;

/**
 * F-013: a RESOLVED pre-sales enquiry (no tenant yet: name/email in submittedBy, free text in the body) is anonymised after 24 months. The row stays (for
 * support statistics) but no longer identifies anyone. The app role cannot delete tickets, so this is an UPDATE in the platform context.
 */
export async function anonymizeOldPreSalesTickets(now: Date = new Date(), only?: string[]): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RESOLVED_MESSAGE_MONTHS);
  return withPlatformContext((tx) =>
    tx.supportTicket.updateMany({
      where: { type: "pre_sales", tenantId: null, status: { in: ["resolved", "closed"] }, createdAt: { lt: cutoff }, NOT: { body: "[erased]" }, ...(only ? { id: { in: only } } : {}) },
      data: { submittedBy: "erased", subject: "[erased]", body: "[erased]" },
    }).then((r) => r.count)
  );
}

export async function sweepContactData(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<{ subscribers: number; messages: number }> {
  const subCutoff = new Date(now.getTime() - PENDING_SUBSCRIBER_DAYS * 86_400_000);
  const msgCutoff = new Date(now);
  msgCutoff.setUTCMonth(msgCutoff.getUTCMonth() - RESOLVED_MESSAGE_MONTHS);
  const tenantIds = scope.tenantId ? [scope.tenantId] : (await prisma.tenant.findMany({ where: { status: { in: ["active", "suspended"] }, deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let subscribers = 0;
  let messages = 0;
  for (const tenantId of tenantIds) {
    const r = await withTenantContext(tenantId, async (tx) => ({
      s: (await tx.newsletterSubscriber.deleteMany({ where: { tenantId, status: "pending", createdAt: { lt: subCutoff } } })).count,
      m: (await tx.customerMessage.deleteMany({ where: { tenantId, status: "resolved", createdAt: { lt: msgCutoff } } })).count,
    }));
    subscribers += r.s;
    messages += r.m;
  }
  return { subscribers, messages };
}

// F-606: a REJECTED (or withdrawn/expired) application keeps the applicant's name, email, registration number and rejection text for 12 months (enough to
// answer an appeal or a repeat applicant), then they are cleared. The row stays as a tombstone (the renamed subdomain keeps the name free); only personal
// data is removed. Tenant has no RLS; the platform context is used like the other lifecycle writes. Idempotent.
export const REJECTED_APPLICATION_MONTHS = 12;
export async function anonymizeOldRejectedApplications(now: Date = new Date(), only?: string[]): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - REJECTED_APPLICATION_MONTHS);
  return withPlatformContext((tx) =>
    tx.tenant.updateMany({
      where: { status: "rejected", updatedAt: { lt: cutoff }, OR: [{ ownerEmail: { not: null } }, { ownerName: { not: null } }, { businessRegistrationNumber: { not: null } }], ...(only ? { id: { in: only } } : {}) },
      data: { ownerName: null, ownerEmail: null, businessRegistrationNumber: null, rejectionReason: null },
    }).then((r) => r.count)
  );
}

// F-606: the platform email delivery log (masked recipient + subject, no body) is kept 90 days. The send path only purges it at random (1% of sends), so the
// daily sweep now does it deterministically. Platform-context RLS; idempotent.
export const EMAIL_LOG_RETENTION_DAYS = 90;
export async function purgeOldEmailLog(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - EMAIL_LOG_RETENTION_DAYS * 86_400_000);
  return withPlatformContext((tx) => tx.platformEmailLog.deleteMany({ where: { createdAt: { lt: cutoff } } }).then((r) => r.count));
}
