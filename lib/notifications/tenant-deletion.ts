import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";

// Module 5.5 (SRS 2.2.3) — one email per individually affected customer `User` row, NOT a single
// email to the tenant owner on their behalf. Called once per customer from the Inngest job's own
// per-customer step.run() (lib/inngest/functions/tenant-deletion-export.ts) — never looped
// synchronously in the delete route's own request handler.
export async function sendCustomerDataExportEmail(params: {
  customerEmail: string;
  customerName: string;
  tenantName: string;
}): Promise<void> {
  const { customerEmail, customerName, tenantName } = params;
  await sendEmailOrThrow({
    to: customerEmail,
    subject: `${tenantName} has closed its AgroSphere storefront`,
    html:
      `<p>Hi ${escapeHtml(customerName)},</p>` +
      `<p>${escapeHtml(tenantName)}'s AgroSphere storefront has been permanently closed. ` +
      `Your account and order history with this store are no longer accessible.</p>` +
      `<p>If you have questions about a specific past order, please contact ${escapeHtml(tenantName)} directly ` +
      `through whatever channel you'd normally use (phone, in-person, etc.) — AgroSphere itself does not ` +
      `retain the ability to answer order-specific questions once a store has closed.</p>` +
      `<p>No further action is needed from you.</p>`,
  });
}
