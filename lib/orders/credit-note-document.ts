import { withTenantContext } from "@/lib/auth-db";
import { renderCreditNotePdf, type CreditNoteData } from "./credit-note-pdf";

// F-1052: load one credit note (tenant-scoped, optionally customer-scoped) and render its PDF on demand. Nothing is stored with a third
// party: the document holds personal and tax data, so it is only ever streamed to an authenticated owner/staff/customer caller.
export const CREDIT_NOTE_NUMBER_PATTERN = /^\d{1,9}$/;

export async function loadCreditNotePdf(p: { tenantId: string; orderId: string; number: number; customerId?: string }): Promise<Buffer | null> {
  const data = await withTenantContext(p.tenantId, async (tx): Promise<CreditNoteData | null> => {
    const note = await tx.creditNote.findFirst({
      where: { tenantId: p.tenantId, orderId: p.orderId, number: p.number, ...(p.customerId ? { order: { customerId: p.customerId } } : {}) },
      select: {
        number: true, amount: true, cumulativeRefunded: true, currency: true, createdAt: true,
        order: { select: { id: true, invoiceNumber: true, total: true, tax: true, customerTaxId: true, shippingAddress: true, customer: { select: { name: true, email: true } } } },
      },
    });
    if (!note) return null;
    const t = await tx.tenant.findUniqueOrThrow({
      where: { id: p.tenantId },
      select: { name: true, supportEmail: true, timezone: true, taxId: true, legalName: true, legalAddress: true, theme: { select: { primaryColor: true } } },
    });
    return {
      number: note.number,
      createdAt: note.createdAt.toISOString(),
      ...(t.timezone && t.timezone !== "UTC" ? { timezone: t.timezone } : {}),
      currency: note.currency.toUpperCase(),
      amount: Number(note.amount),
      cumulativeRefunded: Number(note.cumulativeRefunded),
      orderId: note.order.id,
      ...(note.order.invoiceNumber ? { invoiceNumber: note.order.invoiceNumber } : {}),
      orderTotal: Number(note.order.total),
      orderTax: Number(note.order.tax),
      tenantName: t.name,
      primaryColor: t.theme?.primaryColor ?? "#1B5E20",
      supportEmail: t.supportEmail,
      ...(t.legalName ? { sellerLegalName: t.legalName } : {}),
      ...(t.legalAddress ? { sellerLegalAddress: t.legalAddress } : {}),
      ...(t.taxId ? { sellerTaxId: t.taxId } : {}),
      customerName: note.order.customer?.name ?? "Customer",
      customerEmail: note.order.customer?.email ?? "",
      ...(note.order.customerTaxId ? { customerTaxId: note.order.customerTaxId } : {}),
      billingAddress: note.order.shippingAddress,
    };
  });
  return data ? renderCreditNotePdf(data) : null;
}

export function creditNotePdfResponse(pdf: Buffer, number: number): Response {
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="credit-note-CN-${String(number).padStart(6, "0")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
