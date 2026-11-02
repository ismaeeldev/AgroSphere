import { createHash } from "node:crypto";
import { PdfDocument, fitText, hexToRgb, textWidth, type PdfPage, type Rgb } from "./pdf-writer";
import { formatOrderNumber } from "./transitions";

// Module 12.2 - pure invoice rendering (no DB, no network). The tax line is ALWAYS InvoiceData.tax,
// i.e. the value read from Order.tax (the amount Stripe Tax charged, persisted by the 8.4 payment
// confirmation handler) - it is never re-computed here.

export const MAX_DETAIL_LINES = 3000; // lines beyond this are rolled into ONE summary row (totals still reconcile)

export interface InvoiceLine { name: string; quantity: number; price: number }

export interface InvoiceData {
  orderId: string;
  invoiceNumber: number;
  createdAt: string; // ISO
  status: string;
  currency: string;
  subtotal: number;
  discountAmount: number;
  tax: number; // Order.tax
  total: number;
  refundedAmount: number;
  tenantName: string;
  primaryColor: string;
  supportEmail: string | null;
  customerName: string;
  customerEmail: string;
  shippingAddress: unknown;
  lines: InvoiceLine[];
}

export function formatInvoiceNumber(n: number): string {
  return `INV-${String(n).padStart(6, "0")}`;
}

export function formatInvoiceMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "code" }).format(amount).replace(/\u00a0/g, " ");
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function shippingAddressLines(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const a = raw as Record<string, unknown>;
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  const cityLine = [s("city"), s("region"), s("postalCode")].filter(Boolean).join(", ");
  return [s("fullName"), s("line1"), s("line2"), cityLine, s("country"), s("phone")].filter(Boolean);
}

/** Stable hash of everything the PDF displays: the cache key ("order version"). */
export function invoiceContentHash(d: InvoiceData): string {
  return createHash("sha256").update(JSON.stringify(d)).digest("hex");
}

const MARGIN = 40;
const TEXT: Rgb = [0.1, 0.1, 0.1];
const MUTED: Rgb = [0.35, 0.35, 0.35];
const COLS = { name: MARGIN, qty: 360, unit: 460, total: 555 };

function contrastWhiteOrBlack(c: Rgb): Rgb {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? [1, 1, 1] : [0, 0, 0];
}

export function renderInvoicePdf(d: InvoiceData): Buffer {
  const doc = new PdfDocument({ title: `${formatInvoiceNumber(d.invoiceNumber)} - ${d.tenantName}`, author: d.tenantName });
  const brand = hexToRgb(d.primaryColor);
  const onBrand = contrastWhiteOrBlack(brand);
  const money = (n: number) => formatInvoiceMoney(n, d.currency);
  let page: PdfPage = doc.addPage();
  let y = 0;

  function header(first: boolean) {
    page.rect(0, page.height - 70, page.width, 70, brand);
    page.text(MARGIN, page.height - 42, fitText(d.tenantName, 18, 330, true), { size: 18, bold: true, color: onBrand });
    page.text(page.width - MARGIN, page.height - 42, "INVOICE", { size: 18, bold: true, color: onBrand, align: "right" });
    y = page.height - 100;
    if (!first) return;
    page.text(MARGIN, y, `Invoice no: ${formatInvoiceNumber(d.invoiceNumber)}`, { size: 10, bold: true, color: TEXT });
    page.text(page.width - MARGIN, y, `Order: ${formatOrderNumber(d.orderId)}`, { size: 10, color: TEXT, align: "right" });
    y -= 14;
    page.text(MARGIN, y, `Date: ${new Date(d.createdAt).toISOString().slice(0, 10)}`, { size: 10, color: TEXT });
    page.text(page.width - MARGIN, y, `Status: ${d.status.replace(/_/g, " ")}`, { size: 10, color: TEXT, align: "right" });
    y -= 26;
    page.text(MARGIN, y, "Billed to", { size: 9, bold: true, color: MUTED });
    page.text(300, y, "Ship to", { size: 9, bold: true, color: MUTED });
    y -= 13;
    page.text(MARGIN, y, fitText(d.customerName, 10, 240), { size: 10, color: TEXT });
    page.text(MARGIN, y - 13, fitText(d.customerEmail, 10, 240), { size: 10, color: TEXT });
    const addr = shippingAddressLines(d.shippingAddress);
    addr.slice(0, 6).forEach((l, i) => page.text(300, y - i * 13, fitText(l, 10, 255), { size: 10, color: TEXT }));
    y -= Math.max(2, Math.min(addr.length, 6)) * 13 + 16;
  }
  function tableHead() {
    page.rect(MARGIN, y - 4, page.width - 2 * MARGIN, 18, [0.94, 0.94, 0.94]);
    page.text(COLS.name + 4, y, "Item", { size: 9, bold: true, color: TEXT });
    page.text(COLS.qty, y, "Qty", { size: 9, bold: true, color: TEXT, align: "right" });
    page.text(COLS.unit, y, "Unit price", { size: 9, bold: true, color: TEXT, align: "right" });
    page.text(COLS.total, y, "Line total", { size: 9, bold: true, color: TEXT, align: "right" });
    y -= 20;
  }
  function ensure(space: number) {
    if (y - space >= 60) return;
    page = doc.addPage();
    header(false);
    tableHead();
  }

  header(true);
  tableHead();
  const detail = d.lines.slice(0, MAX_DETAIL_LINES);
  const rest = d.lines.slice(MAX_DETAIL_LINES);
  const rows: InvoiceLine[] = [...detail];
  if (rest.length > 0) {
    const sum = rest.reduce((s, l) => s + Math.round(l.price * 100) * l.quantity, 0) / 100;
    const qty = rest.reduce((s, l) => s + l.quantity, 0);
    rows.push({ name: `${rest.length} additional line items`, quantity: qty, price: qty > 0 ? sum / qty : 0 });
  }
  for (const l of rows) {
    ensure(18);
    const lineTotal = Math.round(l.price * 100) * l.quantity / 100;
    page.text(COLS.name + 4, y, fitText(l.name, 9.5, COLS.qty - COLS.name - 50), { size: 9.5, color: TEXT });
    page.text(COLS.qty, y, String(l.quantity), { size: 9.5, color: TEXT, align: "right" });
    page.text(COLS.unit, y, money(l.price), { size: 9.5, color: TEXT, align: "right" });
    page.text(COLS.total, y, money(lineTotal), { size: 9.5, color: TEXT, align: "right" });
    page.line(MARGIN, y - 5, page.width - MARGIN, y - 5, [0.9, 0.9, 0.9]);
    y -= 17;
  }

  const totals: [string, string, boolean][] = [["Subtotal", money(d.subtotal), false]];
  if (d.discountAmount > 0) totals.push(["Discount", `-${money(d.discountAmount)}`, false]);
  totals.push(["Tax (Stripe Tax)", money(d.tax), false], ["Total", money(d.total), true]);
  if (d.refundedAmount > 0) {
    totals.push(["Refunded", `-${money(d.refundedAmount)}`, false]);
    totals.push(["Net after refund", money(Math.round((d.total - d.refundedAmount) * 100) / 100), true]);
  }
  ensure(totals.length * 16 + 50);
  y -= 8;
  for (const [label, value, strong] of totals) {
    if (strong) page.line(340, y + 12, page.width - MARGIN, y + 12, [0.6, 0.6, 0.6]);
    page.text(COLS.unit, y, label, { size: strong ? 11 : 10, bold: strong, color: TEXT, align: "right" });
    page.text(COLS.total, y, value, { size: strong ? 11 : 10, bold: strong, color: TEXT, align: "right" });
    y -= 16;
  }
  y -= 10;
  page.text(MARGIN, y, "Tax shown is the amount calculated by Stripe Tax and charged at checkout.", { size: 8.5, color: MUTED });
  if (d.supportEmail) page.text(MARGIN, y - 12, `Questions? ${d.supportEmail}`, { size: 8.5, color: MUTED });

  const n = doc.pages.length;
  doc.pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${n}`;
    p.text(p.width / 2 - textWidth(label, 8) / 2, 28, label, { size: 8, color: MUTED });
  });
  return doc.save();
}
