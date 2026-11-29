import { createHash } from "node:crypto";
import { PdfDocument, fitText, hexToRgb, textWidth, type PdfJpeg, type PdfPage, type Rgb } from "./pdf-writer";
import { formatOrderNumber } from "./transitions";
import { formatInvoiceNumber } from "./invoice-number";
import { localDateKey, normalizeTimeZone } from "@/lib/tz";

// Module 12.2 - pure invoice rendering (no DB, no network). The tax line is ALWAYS InvoiceData.tax,
// i.e. the value read from Order.tax (the amount Stripe Tax charged, persisted by the 8.4 payment
// confirmation handler) - it is never re-computed here.

export const MAX_DETAIL_LINES = 3000; // lines beyond this are rolled into ONE summary row (totals still reconcile)

export interface InvoiceLine { name: string; quantity: number; price: number; detail?: string; /** Exact line total (roll-up row, where quantity x price is not representable). */ total?: number }

export interface InvoiceData {
  orderId: string;
  invoiceNumber: number;
  createdAt: string; // ISO
  /** Tenant IANA timezone for the invoice date; omitted = UTC (keeps the content hash of pre-existing invoices stable). */
  timezone?: string;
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
  /** SF2: the store's tax ID / GST number and the customer's optional one. Omitted when empty (keeps old invoice hashes stable). */
  sellerTaxId?: string;
  /** F-1052: registered business name and address of the seller. Omitted when empty (keeps old invoice hashes stable). */
  sellerLegalName?: string;
  sellerLegalAddress?: string;
  /** F-1379: dealer licence line (number, issuer, validity). Omitted when empty (keeps old invoice hashes stable). */
  sellerDealerLicence?: string;
  customerTaxId?: string;
  /** Where the logo comes from: the store logo URL (Cloudinary), or "platform" (the AgroSphere mark, used by the demo store). Omitted = monogram. */
  logoKey?: string;
  /** Bumped when the printed layout changes, so stored invoices are regenerated in the new design once. */
  layoutVersion?: number;
  lines: InvoiceLine[];
}

export { formatInvoiceNumber };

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
  return [s("fullName"), s("line1"), s("line2"), s("landmark"), cityLine, s("country"), s("phone"), s("gpsPin") ? `GPS: ${s("gpsPin")}` : ""].filter(Boolean);
}

/** Stable hash of everything the PDF displays: the cache key ("order version"). */
export function invoiceContentHash(d: InvoiceData): string {
  return createHash("sha256").update(JSON.stringify(d)).digest("hex");
}

const MARGIN = 40;
const TEXT: Rgb = [0.09, 0.11, 0.14]; // Slate 900
const MUTED: Rgb = [0.42, 0.46, 0.52]; // Slate 500
const BORDER: Rgb = [0.89, 0.91, 0.93]; // Slate 200
const BG_SUBTLE: Rgb = [0.97, 0.98, 0.99]; // Slate 50/100
const COLS = { name: MARGIN + 8, qty: 345, unit: 440, total: 545 };

function contrastWhiteOrBlack(c: Rgb): Rgb {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? [1, 1, 1] : [0.09, 0.11, 0.14];
}

export interface InvoiceAssets {
  logo?: PdfJpeg | null;
}

export function renderInvoicePdf(d: InvoiceData, assets: InvoiceAssets = {}): Buffer {
  const doc = new PdfDocument({ title: `${formatInvoiceNumber(d.invoiceNumber)} - ${d.tenantName}`, author: d.tenantName });
  const brand = hexToRgb(d.primaryColor);
  const onBrand = contrastWhiteOrBlack(brand);
  const money = (n: number) => formatInvoiceMoney(n, d.currency);
  let page: PdfPage = doc.addPage();
  let y = 0;
  const logo = assets.logo ?? null;
  const logoName = logo ? doc.addJpeg(logo) : null;
  const monogram = (Array.from(d.tenantName.trim()).find((c) => /[A-Za-z0-9]/.test(c)) ?? "S").toUpperCase();
  const statusLabel = d.status.replace(/_/g, " ").toUpperCase();
  const statusTone: { fill: Rgb; ink: Rgb } =
    d.status === "refunded"
      ? { fill: [0.99, 0.9, 0.9], ink: [0.65, 0.12, 0.12] }
      : ["cancelled", "payment_failed", "pending"].includes(d.status)
        ? { fill: [0.95, 0.95, 0.96], ink: [0.35, 0.38, 0.43] }
        : { fill: [0.87, 0.96, 0.89], ink: [0.08, 0.42, 0.18] };

  function header(first: boolean) {
    if (first) {
      // Brand band: logo tile + store name on the left, INVOICE + number on the right.
      const bandH = 104;
      page.rect(0, page.height - bandH, page.width, bandH, brand);
      const tile = 60;
      const tx = MARGIN;
      const ty = page.height - bandH + (bandH - tile) / 2;
      page.roundRect(tx, ty, tile, tile, 12, [1, 1, 1]);
      if (logo && logoName) {
        const box = tile - 12;
        const sc = Math.min(box / logo.width, box / logo.height);
        const w = logo.width * sc;
        const h = logo.height * sc;
        page.image(logoName, tx + (tile - w) / 2, ty + (tile - h) / 2, w, h);
      } else {
        page.text(tx + tile / 2 - textWidth(monogram, 28, true) / 2, ty + tile / 2 - 10, monogram, { size: 28, bold: true, color: brand });
      }
      const nx = tx + tile + 16;
      page.text(nx, ty + tile - 24, fitText(d.tenantName, 18, 290, true), { size: 18, bold: true, color: onBrand });
      const sub = d.sellerLegalName && d.sellerLegalName !== d.tenantName ? d.sellerLegalName : d.supportEmail ?? "";
      if (sub) page.text(nx, ty + tile - 41, fitText(sub, 9.5, 290), { size: 9.5, color: onBrand });
      page.text(page.width - MARGIN, ty + tile - 22, "INVOICE", { size: 26, bold: true, color: onBrand, align: "right" });
      page.text(page.width - MARGIN, ty + tile - 42, formatInvoiceNumber(d.invoiceNumber), { size: 11, bold: true, color: onBrand, align: "right" });

      // Key facts row: date, order reference, currency, and the payment status as a pill.
      y = page.height - bandH - 30;
      const facts: [string, string][] = [
        ["INVOICE DATE", localDateKey(new Date(d.createdAt), normalizeTimeZone(d.timezone))],
        ["ORDER REFERENCE", formatOrderNumber(d.orderId)],
        ["CURRENCY", d.currency],
      ];
      const factX = [MARGIN, 190, 330];
      facts.forEach(([k, v], i) => {
        page.text(factX[i], y, k, { size: 7.5, bold: true, color: MUTED });
        page.text(factX[i], y - 14, v, { size: 10.5, bold: true, color: TEXT });
      });
      const pillW = textWidth(statusLabel, 8.5, true) + 24;
      page.roundRect(page.width - MARGIN - pillW, y - 18, pillW, 22, 11, statusTone.fill);
      page.text(page.width - MARGIN - pillW / 2 - textWidth(statusLabel, 8.5, true) / 2, y - 11, statusLabel, { size: 8.5, bold: true, color: statusTone.ink });

      y -= 38;
      page.line(MARGIN, y, page.width - MARGIN, y, BORDER, 0.75);
      y -= 20;

      // Three columns: seller, billed to, shipped to.
      const cols = [MARGIN, 218, 396];
      const colW = 158;
      const top = y;
      page.text(cols[0], top, "FROM", { size: 7.5, bold: true, color: MUTED });
      page.text(cols[1], top, "BILLED TO", { size: 7.5, bold: true, color: MUTED });
      page.text(cols[2], top, "SHIPPED TO", { size: 7.5, bold: true, color: MUTED });

      let fromY = top - 14;
      page.text(cols[0], fromY, fitText(d.sellerLegalName || d.tenantName, 10, colW, true), { size: 10, bold: true, color: TEXT });
      if (d.sellerLegalAddress) {
        for (const l of d.sellerLegalAddress.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 3)) {
          fromY -= 12;
          page.text(cols[0], fromY, fitText(l, 9, colW), { size: 9, color: MUTED });
        }
      }
      if (d.sellerTaxId) {
        fromY -= 12;
        page.text(cols[0], fromY, fitText(`Tax ID: ${d.sellerTaxId}`, 9, colW), { size: 9, color: MUTED });
      }
      if (d.sellerDealerLicence) {
        fromY -= 12;
        page.text(cols[0], fromY, fitText(d.sellerDealerLicence, 8.5, colW), { size: 8.5, color: MUTED });
      }

      let billY = top - 14;
      page.text(cols[1], billY, fitText(d.customerName, 10, colW, true), { size: 10, bold: true, color: TEXT });
      billY -= 13;
      page.text(cols[1], billY, fitText(d.customerEmail, 9, colW), { size: 9, color: MUTED });
      if (d.customerTaxId) {
        billY -= 12;
        page.text(cols[1], billY, fitText(`Tax ID: ${d.customerTaxId}`, 9, colW), { size: 9, color: MUTED });
      }

      let shipY = top - 14;
      const addr = shippingAddressLines(d.shippingAddress);
      if (addr.length > 0) {
        addr.slice(0, 6).forEach((l, i) => {
          page.text(cols[2], shipY - i * 12, fitText(l, 9, colW, i === 0), { size: i === 0 ? 10 : 9, color: i === 0 ? TEXT : MUTED, bold: i === 0 });
        });
        shipY -= (Math.min(addr.length, 6) - 1) * 12;
      } else {
        page.text(cols[2], shipY, "Same as billing / electronic fulfilment", { size: 9, color: MUTED });
      }

      y = Math.min(fromY, billY, shipY) - 28;
    } else {
      // Continuation pages: a slim brand strip with the store, invoice number and order.
      page.rect(0, page.height - 34, page.width, 34, brand);
      page.text(MARGIN, page.height - 21, `${fitText(d.tenantName, 11, 250, true)} · Invoice ${formatInvoiceNumber(d.invoiceNumber)}`, { size: 10, bold: true, color: onBrand });
      page.text(page.width - MARGIN, page.height - 21, `Order ${formatOrderNumber(d.orderId)}`, { size: 10, color: onBrand, align: "right" });
      y = page.height - 64;
    }
  }

  function tableHead() {
    const tableWidth = page.width - 2 * MARGIN;
    page.roundRect(MARGIN, y - 6, tableWidth, 22, 4, brand);

    page.text(COLS.name, y + 2, "DESCRIPTION", { size: 7.5, bold: true, color: onBrand });
    page.text(COLS.qty, y + 2, "QTY", { size: 7.5, bold: true, color: onBrand, align: "right" });
    page.text(COLS.unit, y + 2, "UNIT PRICE", { size: 7.5, bold: true, color: onBrand, align: "right" });
    page.text(COLS.total, y + 2, "AMOUNT", { size: 7.5, bold: true, color: onBrand, align: "right" });
    y -= 22;
  }

  function ensure(space: number) {
    if (y - space >= 75) return;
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
    rows.push({ name: `${rest.length} additional line items`, quantity: qty, price: qty > 0 ? sum / qty : 0, total: sum });
  }

  for (let idx = 0; idx < rows.length; idx++) {
    const l = rows[idx];
    ensure(l.detail ? 30 : 22);
    const lineTotal = l.total ?? Math.round(l.price * 100) * l.quantity / 100;
    
    // Zebra striping for enhanced table readability
    if (idx % 2 === 1) {
      const rowHeight = l.detail ? 26 : 18;
      page.rect(MARGIN, y - (l.detail ? 12 : 5), page.width - 2 * MARGIN, rowHeight, [0.985, 0.99, 0.995]);
    }

    page.text(COLS.name, y, fitText(l.name, 9.5, COLS.qty - COLS.name - 30, true), { size: 9.5, bold: true, color: TEXT });
    page.text(COLS.qty, y, String(l.quantity), { size: 9.5, color: TEXT, align: "right" });
    page.text(COLS.unit, y, money(l.price), { size: 9.5, color: MUTED, align: "right" });
    page.text(COLS.total, y, money(lineTotal), { size: 9.5, bold: true, color: TEXT, align: "right" });
    
    if (l.detail) {
      y -= 11;
      page.text(COLS.name, y, fitText(l.detail, 8, COLS.qty - COLS.name - 30), { size: 8, color: MUTED });
    }
    
    y -= 5;
    page.line(MARGIN, y, page.width - MARGIN, y, BORDER, 0.4);
    y -= 13;
  }

  // Summary financial calculations
  const totals: [string, string, boolean][] = [["Subtotal", money(d.subtotal), false]];
  if (d.discountAmount > 0) totals.push(["Discount applied", `-${money(d.discountAmount)}`, false]);
  totals.push(["Tax (Stripe Tax)", money(d.tax), false], ["Total amount", money(d.total), true]);
  if (d.refundedAmount > 0) {
    totals.push(["Refunded to customer", `-${money(d.refundedAmount)}`, false]);
    totals.push(["Net paid", money(Math.round((d.total - d.refundedAmount) * 100) / 100), true]);
  }

  ensure(totals.length * 18 + 70);
  y -= 12;

  // Render totals in a crisp, aligned financial box
  const summaryBoxWidth = 230;
  const summaryBoxX = page.width - MARGIN - summaryBoxWidth;
  
  for (const [label, value, strong] of totals) {
    if (strong) {
      y -= 8; // clear the row above before the highlighted box
      page.rectFillStroke(summaryBoxX - 8, y - 6, summaryBoxWidth + 8, 22, BG_SUBTLE, BORDER, 0.5);
      page.text(summaryBoxX, y + 1, label, { size: 10.5, bold: true, color: TEXT });
      page.text(COLS.total, y + 1, value, { size: 11, bold: true, color: brand, align: "right" });
      y -= 22;
    } else {
      page.text(summaryBoxX, y, label, { size: 9, color: MUTED });
      page.text(COLS.total, y, value, { size: 9.5, bold: false, color: TEXT, align: "right" });
      y -= 15;
    }
  }

  y -= 25;
  // Bottom notices box
  page.line(MARGIN, y + 12, page.width - MARGIN, y + 12, BORDER, 0.5);
  page.text(MARGIN, y - 2, `Thank you for your business, ${fitText(d.customerName.split(" ")[0] || "valued customer", 10, 200, true)}.`, { size: 10.5, bold: true, color: TEXT });
  page.text(MARGIN, y - 18, "Tax calculated and collected via Stripe Tax at checkout.", { size: 8, color: MUTED });
  page.text(MARGIN, y - 28, "Shipping and delivery are arranged and charged separately by the merchant.", { size: 8, color: MUTED });
  if (d.supportEmail) page.text(MARGIN, y - 38, `Need assistance with this invoice? Contact ${d.supportEmail}`, { size: 8, color: MUTED });

  const n = doc.pages.length;
  doc.pages.forEach((p, i) => {
    p.rect(0, 0, p.width, 5, brand);
    const label = `Page ${i + 1} of ${n}`;
    p.text(p.width / 2 - textWidth(label, 8) / 2, 24, label, { size: 8, color: MUTED });
  });
  return doc.save();
}
