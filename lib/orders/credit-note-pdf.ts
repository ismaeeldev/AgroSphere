import { PdfDocument, fitText, hexToRgb, textWidth, type PdfPage, type Rgb } from "./pdf-writer";
import { formatOrderNumber } from "./transitions";
import { formatInvoiceNumber } from "./invoice-number";
import { formatCreditNoteNumber } from "./credit-note-number";
import { formatInvoiceMoney, shippingAddressLines } from "./invoice-pdf";
import { localDateKey, normalizeTimeZone } from "@/lib/tz";

// F-1052 - pure credit note rendering (no DB, no network), same look as the invoice. A credit note is the tax document for ONE refund:
// it carries its own number, the number of the invoice it corrects (when one was issued), the seller's legal identity and the buyer's.
// The tax part is the refund's pro-rata share of the tax actually charged on the order (never re-computed from a tax rate).

export interface CreditNoteData {
  number: number;
  createdAt: string; // ISO
  timezone?: string;
  currency: string;
  /** The refunded amount of THIS note (gross, major units). */
  amount: number;
  /** Total refunded on the order after this note. */
  cumulativeRefunded: number;
  orderId: string;
  /** Number of the invoice this note corrects; omitted when no invoice was ever issued for the order. */
  invoiceNumber?: number;
  orderTotal: number;
  orderTax: number;
  tenantName: string;
  primaryColor: string;
  supportEmail: string | null;
  sellerLegalName?: string;
  sellerLegalAddress?: string;
  sellerTaxId?: string;
  customerName: string;
  customerEmail: string;
  customerTaxId?: string;
  billingAddress?: unknown;
}

const MARGIN = 40;
const TEXT: Rgb = [0.1, 0.1, 0.1];
const MUTED: Rgb = [0.35, 0.35, 0.35];

function contrastWhiteOrBlack(c: Rgb): Rgb {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? [1, 1, 1] : [0, 0, 0];
}

/** The refund's share of the order tax, to the cent. 0 when the order carried no tax. */
export function creditNoteTaxPart(amount: number, orderTotal: number, orderTax: number): number {
  if (!(orderTotal > 0) || !(orderTax > 0)) return 0;
  return Math.min(orderTax, Math.round(((amount * orderTax) / orderTotal) * 100) / 100);
}

export function renderCreditNotePdf(d: CreditNoteData): Buffer {
  const num = formatCreditNoteNumber(d.number);
  const doc = new PdfDocument({ title: `${num} - ${d.tenantName}`, author: d.tenantName });
  const brand = hexToRgb(d.primaryColor);
  const onBrand = contrastWhiteOrBlack(brand);
  const money = (n: number) => formatInvoiceMoney(n, d.currency);
  const page: PdfPage = doc.addPage();
  page.rect(0, page.height - 70, page.width, 70, brand);
  page.text(MARGIN, page.height - 42, fitText(d.tenantName, 18, 300, true), { size: 18, bold: true, color: onBrand });
  page.text(page.width - MARGIN, page.height - 42, "CREDIT NOTE", { size: 18, bold: true, color: onBrand, align: "right" });
  let y = page.height - 100;

  page.text(MARGIN, y, `Credit note no: ${num}`, { size: 10, bold: true, color: TEXT });
  page.text(page.width - MARGIN, y, `Order: ${formatOrderNumber(d.orderId)}`, { size: 10, color: TEXT, align: "right" });
  y -= 14;
  page.text(MARGIN, y, `Date: ${localDateKey(new Date(d.createdAt), normalizeTimeZone(d.timezone))}`, { size: 10, color: TEXT });
  page.text(page.width - MARGIN, y, d.invoiceNumber ? `Corrects invoice: ${formatInvoiceNumber(d.invoiceNumber)}` : "Corrects: order payment", { size: 10, color: TEXT, align: "right" });
  y -= 28;

  page.text(MARGIN, y, "Issued by", { size: 9, bold: true, color: MUTED });
  page.text(300, y, "Credited to", { size: 9, bold: true, color: MUTED });
  y -= 13;
  const seller = [
    d.sellerLegalName || d.tenantName,
    ...(d.sellerLegalAddress ? d.sellerLegalAddress.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 4) : []),
    ...(d.sellerTaxId ? [`Tax ID: ${d.sellerTaxId}`] : []),
  ];
  const buyer = [
    d.customerName,
    d.customerEmail,
    ...(d.customerTaxId ? [`Customer tax ID: ${d.customerTaxId}`] : []),
    ...shippingAddressLines(d.billingAddress).filter((l) => l !== d.customerName).slice(0, 4),
  ];
  seller.slice(0, 7).forEach((l, i) => page.text(MARGIN, y - i * 13, fitText(l, 10, 240, i === 0), { size: 10, bold: i === 0, color: TEXT }));
  buyer.slice(0, 7).forEach((l, i) => page.text(300, y - i * 13, fitText(l, 10, 255), { size: 10, color: TEXT }));
  y -= Math.max(Math.min(seller.length, 7), Math.min(buyer.length, 7)) * 13 + 22;

  page.rect(MARGIN, y - 4, page.width - 2 * MARGIN, 18, [0.94, 0.94, 0.94]);
  page.text(MARGIN + 4, y, "Description", { size: 9, bold: true, color: TEXT });
  page.text(page.width - MARGIN, y, "Amount", { size: 9, bold: true, color: TEXT, align: "right" });
  y -= 22;
  const desc = `Refund of order ${formatOrderNumber(d.orderId)}${d.invoiceNumber ? ` (invoice ${formatInvoiceNumber(d.invoiceNumber)})` : ""}`;
  page.text(MARGIN + 4, y, fitText(desc, 10, 380), { size: 10, color: TEXT });
  page.text(page.width - MARGIN, y, money(d.amount), { size: 10, color: TEXT, align: "right" });
  page.line(MARGIN, y - 6, page.width - MARGIN, y - 6, [0.9, 0.9, 0.9]);
  y -= 28;

  const tax = creditNoteTaxPart(d.amount, d.orderTotal, d.orderTax);
  const rows: [string, string, boolean][] = [];
  if (tax > 0) rows.push(["Net credited", money(Math.round((d.amount - tax) * 100) / 100), false], ["Tax credited (pro rata)", money(tax), false]);
  rows.push(["Total credited", money(d.amount), true]);
  for (const [label, value, strong] of rows) {
    if (strong) page.line(340, y + 12, page.width - MARGIN, y + 12, [0.6, 0.6, 0.6]);
    page.text(460, y, label, { size: strong ? 11 : 10, bold: strong, color: TEXT, align: "right" });
    page.text(page.width - MARGIN, y, value, { size: strong ? 11 : 10, bold: strong, color: TEXT, align: "right" });
    y -= 16;
  }
  y -= 12;
  page.text(MARGIN, y, `Refunded so far on this order: ${money(d.cumulativeRefunded)} of ${money(d.orderTotal)}.`, { size: 8.5, color: MUTED });
  page.text(MARGIN, y - 12, "The refund is returned to the original payment method by the payment processor; timing depends on your bank.", { size: 8.5, color: MUTED });
  page.text(MARGIN, y - 24, "Tax is this refund's share of the tax charged on the order (Stripe Tax), not a new calculation.", { size: 8.5, color: MUTED });
  if (d.supportEmail) page.text(MARGIN, y - 36, `Questions? ${d.supportEmail}`, { size: 8.5, color: MUTED });
  const label = "Page 1 of 1";
  page.text(page.width / 2 - textWidth(label, 8) / 2, 28, label, { size: 8, color: MUTED });
  return doc.save();
}
