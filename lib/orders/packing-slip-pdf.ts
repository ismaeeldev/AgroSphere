import { PdfDocument, fitText, hexToRgb, textWidth, type PdfPage, type Rgb } from "./pdf-writer";
import { formatOrderNumber } from "./transitions";
import { shippingAddressLines } from "./invoice-pdf";
import { localDateKey, normalizeTimeZone } from "@/lib/tz";

// F-1336 - pure packing slip / delivery note (no DB, no network). No prices: it travels in the box. Each line shows quantity, name, SKU, lot and
// an empty "picked" tick box so the packer can mark it; restricted-use lines are flagged so nobody ships them without the licence check.

export interface PackingSlipLine { name: string; quantity: number; sku?: string | null; lot?: string | null; trace?: string | null; restricted?: boolean; dangerous?: boolean }
export interface PackingSlipData {
  orderId: string;
  createdAt: string; // ISO
  timezone?: string;
  tenantName: string;
  primaryColor: string;
  supportEmail: string | null;
  customerName: string;
  customerPhone?: string | null;
  shippingAddress: unknown;
  trackingNumber?: string | null;
  trackingCarrier?: string | null;
  licenceRef?: string | null;
  licenceVerified?: boolean;
  lines: PackingSlipLine[];
}

const MARGIN = 40;
const TEXT: Rgb = [0.1, 0.1, 0.1];
const MUTED: Rgb = [0.35, 0.35, 0.35];
export const PACKING_SLIP_MAX_LINES = 600;

function contrastWhiteOrBlack(c: Rgb): Rgb {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? [1, 1, 1] : [0, 0, 0];
}

export function renderPackingSlipPdf(d: PackingSlipData): Buffer {
  const doc = new PdfDocument({ title: `Packing slip ${formatOrderNumber(d.orderId)} - ${d.tenantName}`, author: d.tenantName });
  const brand = hexToRgb(d.primaryColor);
  const onBrand = contrastWhiteOrBlack(brand);
  let page: PdfPage = doc.addPage();
  let y = 0;
  const header = (first: boolean) => {
    page.rect(0, page.height - 70, page.width, 70, brand);
    page.text(MARGIN, page.height - 42, fitText(d.tenantName, 18, 330, true), { size: 18, bold: true, color: onBrand });
    page.text(page.width - MARGIN, page.height - 42, "PACKING SLIP", { size: 18, bold: true, color: onBrand, align: "right" });
    y = page.height - 100;
    if (!first) return;
    page.text(MARGIN, y, `Order: ${formatOrderNumber(d.orderId)}`, { size: 11, bold: true, color: TEXT });
    page.text(page.width - MARGIN, y, `Date: ${localDateKey(new Date(d.createdAt), normalizeTimeZone(d.timezone))}`, { size: 10, color: TEXT, align: "right" });
    y -= 26;
    page.text(MARGIN, y, "Ship to", { size: 9, bold: true, color: MUTED });
    y -= 13;
    const addr = shippingAddressLines(d.shippingAddress);
    const block = addr.length ? addr : [d.customerName];
    block.slice(0, 7).forEach((l, i) => page.text(MARGIN, y - i * 13, fitText(l, 10, 300), { size: 10, color: TEXT }));
    if (d.trackingNumber) page.text(330, y, fitText(`${d.trackingCarrier ? d.trackingCarrier + " " : ""}${d.trackingNumber}`, 10, 225), { size: 10, color: TEXT });
    if (d.trackingNumber) page.text(330, y + 13, "Tracking", { size: 9, bold: true, color: MUTED });
    if (d.licenceRef) {
      page.text(330, y - 26, "Applicator licence", { size: 9, bold: true, color: MUTED });
      page.text(330, y - 39, fitText(`${d.licenceRef} (${d.licenceVerified ? "verified" : "NOT VERIFIED"})`, 10, 225), { size: 10, bold: !d.licenceVerified, color: TEXT });
    }
    y -= Math.max(Math.min(block.length, 7), d.licenceRef ? 4 : 1) * 13 + 18;
  };
  const head = () => {
    page.rect(MARGIN, y - 4, page.width - 2 * MARGIN, 18, [0.94, 0.94, 0.94]);
    page.text(MARGIN + 4, y, "Picked", { size: 9, bold: true, color: TEXT });
    page.text(MARGIN + 60, y, "Qty", { size: 9, bold: true, color: TEXT });
    page.text(MARGIN + 100, y, "Item", { size: 9, bold: true, color: TEXT });
    page.text(page.width - MARGIN, y, "Lot", { size: 9, bold: true, color: TEXT, align: "right" });
    y -= 20;
  };
  const ensure = (space: number) => {
    if (y - space >= 60) return;
    page = doc.addPage();
    header(false);
    head();
  };
  header(true);
  head();
  for (const l of d.lines.slice(0, PACKING_SLIP_MAX_LINES)) {
    ensure(30);
    page.rect(MARGIN + 8, y - 2, 9, 9, [1, 1, 1]);
    page.line(MARGIN + 8, y - 2, MARGIN + 17, y - 2, TEXT, 0.8); page.line(MARGIN + 8, y + 7, MARGIN + 17, y + 7, TEXT, 0.8);
    page.line(MARGIN + 8, y - 2, MARGIN + 8, y + 7, TEXT, 0.8); page.line(MARGIN + 17, y - 2, MARGIN + 17, y + 7, TEXT, 0.8);
    page.text(MARGIN + 60, y, String(l.quantity), { size: 11, bold: true, color: TEXT });
    page.text(MARGIN + 100, y, fitText(l.name + (l.restricted ? "  [RESTRICTED USE]" : "") + (l.dangerous ? "  [DANGEROUS GOODS]" : ""), 10, 300, !!(l.restricted || l.dangerous)), { size: 10, bold: !!(l.restricted || l.dangerous), color: TEXT });
    page.text(page.width - MARGIN, y, fitText(l.lot ?? "", 9.5, 110), { size: 9.5, color: TEXT, align: "right" });
    const sub = [l.sku ? "SKU " + l.sku : "", l.trace ?? ""].filter(Boolean).join("  |  ");
    if (sub) { y -= 11; page.text(MARGIN + 100, y, fitText(sub, 8, 400), { size: 8, color: MUTED }); }
    page.line(MARGIN, y - 6, page.width - MARGIN, y - 6, [0.9, 0.9, 0.9]);
    y -= 20;
  }
  if (d.lines.length > PACKING_SLIP_MAX_LINES) {
    ensure(30);
    page.text(MARGIN + 100, y, `${d.lines.length - PACKING_SLIP_MAX_LINES} more lines are in the order; open it in the dashboard.`, { size: 9, color: MUTED });
    y -= 20;
  }
  ensure(50);
  y -= 8;
  page.text(MARGIN, y, "Packed by: ______________________    Checked by: ______________________", { size: 9, color: MUTED });
  if (d.supportEmail) page.text(MARGIN, y - 14, `Questions? ${d.supportEmail}`, { size: 8.5, color: MUTED });
  const n = doc.pages.length;
  doc.pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${n}`;
    p.text(p.width / 2 - textWidth(label, 8) / 2, 28, label, { size: 8, color: MUTED });
  });
  return doc.save();
}
