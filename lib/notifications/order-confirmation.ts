import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { formatOrderNumber } from "@/lib/orders/transitions";
import { sendIndividually } from "@/lib/notifications/send-individually";
import { prisma } from "@/lib/prisma";

// Module 8.4 — payment-confirmation email (SRS 6.6 step 2 / 6.16 step 5). Same plain-function-over-
// sendEmailOrThrow shape as lib/notifications/orders.ts (6.5). Never shows applicationFeeAmount.
//
// INTEGRATION POINT (SRS 3.14.3): `invoicePdfUrl` is undefined until the invoice/tax-PDF module
// exists; it then supplies a URL and this template needs no change.

export interface ConfirmationEmailOrder {
  orderId: string;
  customerEmail: string;
  customerName: string;
  tenantName: string;
  oversold: boolean;
  currency: string;
  items: { name: string; price: number; quantity: number }[];
  subtotal: number;
  discountAmount: number;
  /** Stripe Tax collected (Order.tax); shown only when > 0. */
  tax?: number;
  total: number;
  shippingAddress: Record<string, unknown>;
  invoicePdfUrl?: string;
  /** Module 9.4 (SRS 3.9.1): the tenant's own support contact; resolved by sendOrderConfirmationEmail when omitted. */
  support?: { email: string | null; phone: string | null; hours: string | null };
}

function money(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function addressLines(a: Record<string, unknown>): string[] {
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  return [
    s("fullName"),
    s("line1"),
    s("line2"),
    [s("city"), s("region"), s("postalCode")].filter(Boolean).join(", "),
    s("country"),
  ].filter(Boolean);
}

export function buildOrderConfirmationHtml(o: ConfirmationEmailOrder): string {
  const num = formatOrderNumber(o.orderId);
  const rows = o.items
    .map(
      (i) =>
        `<tr><td>${escapeHtml(i.name)}</td><td align="right">${i.quantity}</td><td align="right">${escapeHtml(money(i.price, o.currency))}</td></tr>`
    )
    .join("");
  const intro = o.oversold
    ? "We've received your payment, but one or more items in your order are currently out of stock. The store has been alerted and will contact you shortly about next steps. Your payment is safe."
    : "We've received your payment and your order is confirmed.";
  const invoice = o.invoicePdfUrl
    ? `<p><a href="${escapeHtml(o.invoicePdfUrl)}">Download your invoice (PDF)</a></p>`
    : `<p>Your invoice will be available soon.</p>`;
  return (
    `<p>Hi ${escapeHtml(o.customerName)},</p><p>${escapeHtml(intro)}</p>` +
    `<p>Order: <strong>${escapeHtml(num)}</strong></p>` +
    `<table cellpadding="4" cellspacing="0" width="100%"><thead><tr><th align="left">Item</th><th align="right">Qty</th><th align="right">Price</th></tr></thead><tbody>${rows}</tbody></table>` +
    `<p>Subtotal: ${escapeHtml(money(o.subtotal, o.currency))}<br/>` +
    (o.discountAmount > 0 ? `Discount: -${escapeHtml(money(o.discountAmount, o.currency))}<br/>` : "") +
    (o.tax && o.tax > 0 ? `Tax: ${escapeHtml(money(o.tax, o.currency))}<br/>` : "") +
    `<strong>Total: ${escapeHtml(money(o.total, o.currency))}</strong></p>` +
    `<p>Shipping to:<br/>${addressLines(o.shippingAddress).map(escapeHtml).join("<br/>")}</p>` +
    invoice +
    supportHtml(o.support) +
    `<p>— ${escapeHtml(o.tenantName)}</p>`
  );
}

function supportHtml(s: ConfirmationEmailOrder["support"]): string {
  if (!s?.email) return "";
  const bits = [`<a href="mailto:${escapeHtml(s.email)}">${escapeHtml(s.email)}</a>`];
  if (s.phone) bits.push(escapeHtml(s.phone));
  return `<p>Questions about your order? Contact the store: ${bits.join(" | ")}${s.hours ? `<br/>${escapeHtml(s.hours)}` : ""}</p>`;
}

/** Live Tenant.support* for the order (tenant id via the existing SECURITY DEFINER order lookup). Never throws. */
export async function resolveSupport(orderId: string): Promise<ConfirmationEmailOrder["support"]> {
  try {
    const rows = await prisma.$queryRaw<{ tenant_id: string }[]>`SELECT * FROM get_order_tenant_context(${orderId})`;
    const tenantId = rows[0]?.tenant_id;
    if (!tenantId) return undefined;
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportEmail: true, supportPhone: true, supportHours: true } });
    return t ? { email: t.supportEmail, phone: t.supportPhone, hours: t.supportHours } : undefined;
  } catch (err) {
    console.error("[order-confirmation] support contact lookup failed; sending without it", err);
    return undefined;
  }
}

export async function sendOrderConfirmationEmail(o: ConfirmationEmailOrder): Promise<void> {
  const num = formatOrderNumber(o.orderId);
  await sendEmailOrThrow({
    to: o.customerEmail,
    subject: `${o.tenantName}: ${o.oversold ? `payment received for order ${num} — item availability issue` : `order ${num} confirmed`}`,
    html: buildOrderConfirmationHtml(o.support === undefined ? { ...o, support: await resolveSupport(o.orderId) } : o),
  });
}

export async function sendOversoldStaffAlertEmail(params: {
  staffEmails: string[];
  tenantName: string;
  orderId: string;
}): Promise<void> {
  if (params.staffEmails.length === 0) return;
  const num = formatOrderNumber(params.orderId);
  await sendIndividually(
    params.staffEmails,
    `${params.tenantName}: stock conflict — resolve order ${num} before fulfillment`,
    `<p>Payment succeeded for order <strong>${escapeHtml(num)}</strong>, but stock was exhausted by a concurrent buyer before payment confirmed.</p>` +
      `<p>Open <strong>/dashboard/orders</strong> to resolve it (refund and cancel, or mark resolved manually) before fulfillment.</p>`
  );
}

/**
 * Module 8 audit (H2): a paid Checkout Session arrived for an order that was already cancelled /
 * payment_failed / refunded. `outcome` says whether the automatic full refund went through.
 */
export async function sendLatePaymentAlertEmail(params: {
  staffEmails: string[];
  tenantName: string;
  orderId: string;
  orderStatus: string;
  outcome: "refunded" | "refund_failed";
  amount?: number;
  currency?: string;
}): Promise<void> {
  if (params.staffEmails.length === 0) return;
  const num = formatOrderNumber(params.orderId);
  const amt = params.amount !== undefined && params.currency ? ` (${money(params.amount, params.currency)})` : "";
  const body =
    params.outcome === "refunded"
      ? `<p>A payment${escapeHtml(amt)} arrived for order <strong>${escapeHtml(num)}</strong>, which was already <strong>${escapeHtml(params.orderStatus.replace(/_/g, " "))}</strong>. It has been refunded to the customer in full automatically. No stock was taken.</p>`
      : `<p>A payment${escapeHtml(amt)} arrived for order <strong>${escapeHtml(num)}</strong>, which was already <strong>${escapeHtml(params.orderStatus.replace(/_/g, " "))}</strong>, and the automatic refund <strong>failed</strong>. Please refund this payment manually from your Stripe dashboard.</p>`;
  await sendIndividually(
    params.staffEmails,
    `${params.tenantName}: payment received for cancelled order ${num} — ${params.outcome === "refunded" ? "auto-refunded" : "manual refund needed"}`,
    body
  );
}
