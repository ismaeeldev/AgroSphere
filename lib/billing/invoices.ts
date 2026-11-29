import { withPlatformContext } from "@/lib/auth-db";

// Module 13.1 - per-tenant PLATFORM invoice history (rows written by the Stripe platform-billing webhook handler; read-only here).
// Platform-context read, bounded (newest 50). Money is integer minor units. Never exposes Stripe ids beyond the invoice id.
export const INVOICE_HISTORY_LIMIT = 50;
export type InvoiceDisplayStatus = "paid" | "open" | "past_due" | "void" | "uncollectible" | "other";

export interface InvoiceRow {
  id: string;
  stripeInvoiceId: string;
  status: InvoiceDisplayStatus;
  currency: string;
  amountDueMinor: number;
  amountPaidMinor: number;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  failedAttempts: number;
  firstPaymentFailedAt: string | null;
  createdAt: string;
}

export function invoiceDisplayStatus(status: string, firstPaymentFailedAt: Date | null): InvoiceDisplayStatus {
  if (status === "open") return firstPaymentFailedAt ? "past_due" : "open";
  if (status === "paid" || status === "void" || status === "uncollectible") return status;
  return "other";
}

export async function getTenantInvoices(tenantId: string): Promise<InvoiceRow[] | null> {
  return withPlatformContext(async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) return null;
    const rows = await tx.platformInvoice.findMany({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: INVOICE_HISTORY_LIMIT });
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    return rows.map((r) => ({
      id: r.id, stripeInvoiceId: r.stripeInvoiceId, status: invoiceDisplayStatus(r.status, r.firstPaymentFailedAt), currency: r.currency,
      amountDueMinor: r.amountDueMinor, amountPaidMinor: r.amountPaidMinor, periodStart: iso(r.periodStart), periodEnd: iso(r.periodEnd),
      paidAt: iso(r.paidAt), failedAttempts: r.failedAttempts, firstPaymentFailedAt: iso(r.firstPaymentFailedAt), createdAt: r.createdAt.toISOString(),
    }));
  });
}
