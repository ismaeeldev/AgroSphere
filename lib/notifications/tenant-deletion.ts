import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";

// Module 5.5 (SRS 2.2.3) — one email per individually affected customer `User` row, NOT a single
// email to the tenant owner on their behalf. Called once per customer from the Inngest job's own
// per-customer step.run() (lib/inngest/functions/tenant-deletion-export.ts).
// This is a deletion NOTICE; it carries no data-export attachment (none is defined by the spec).
export async function sendCustomerDataExportEmail(params: {
  customerEmail: string;
  customerName: string;
  tenantName: string;
  deletionDate?: string | null;
  /** B-11: single-customer download link for the data export. */
  exportUrl?: string;
  idempotencyKey?: string;
}): Promise<void> {
  const { customerEmail, customerName, tenantName, deletionDate } = params;
  const when = deletionDate ? `on ${escapeHtml(deletionDate)}` : "after a recovery window";
  await sendEmailOrThrow({
    idempotencyKey: params.idempotencyKey,
    to: customerEmail,
    subject: `${tenantName}'s AgroSphere storefront is scheduled for deletion`,
    html:
      `<p>Hi ${escapeHtml(customerName)},</p>` +
      `<p>${escapeHtml(tenantName)}'s AgroSphere storefront has been scheduled for deletion. ` +
      `Your account data with this store will be removed ${when}, once the recovery window ends.</p>` +
      `<p>If you have questions about the store or a past order, please contact ${escapeHtml(tenantName)} directly.</p>` +
      (params.exportUrl
        ? `<p>You can download a copy of your orders and account data from this store here: <a href="${escapeHtml(params.exportUrl)}">Download my data</a>. The link is for you only and expires 30 days after the store is permanently deleted.</p>`
        : `<p>No action is needed from you.</p>`),
  });
}
