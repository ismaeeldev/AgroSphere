import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { withOrderEmailContext } from "@/lib/demo/order-context";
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
  /** F-213: false = the address on the account is not verified, so the mail carries no shipping address (it may belong to someone else). Undefined (old queued mails) = show. */
  emailVerified?: boolean;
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
  /** SD-305: the customer's authenticated order page (login required); the invoice download button lives there. Used when there is no direct PDF link. */
  orderUrl?: string;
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
    s("landmark"),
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
    : o.orderUrl
      ? `<p><a href="${escapeHtml(o.orderUrl)}">View your order and download your invoice</a> (sign in required)</p>`
      : `<p>Your invoice will be available soon.</p>`;
  return (
    `<p>Hi ${escapeHtml(o.customerName)},</p><p>${escapeHtml(intro)}</p>` +
    `<p>Order: <strong>${escapeHtml(num)}</strong></p>` +
    `<table cellpadding="4" cellspacing="0" width="100%"><thead><tr><th align="left">Item</th><th align="right">Qty</th><th align="right">Price</th></tr></thead><tbody>${rows}</tbody></table>` +
    `<p>Subtotal: ${escapeHtml(money(o.subtotal, o.currency))}<br/>` +
    (o.discountAmount > 0 ? `Discount: -${escapeHtml(money(o.discountAmount, o.currency))}<br/>` : "") +
    (o.tax && o.tax > 0 ? `Tax: ${escapeHtml(money(o.tax, o.currency))}<br/>` : "") +
    `<strong>Total: ${escapeHtml(money(o.total, o.currency))}</strong></p>` +
    `<p style="font-size:12px;color:#666">Shipping and delivery are arranged and charged separately by the seller; they are not included in this total.</p>` +
    (o.emailVerified === false
      ? `<p>For your privacy the delivery address is not shown here because this email address has not been verified. Sign in and verify your email to see your order details.</p>`
      : `<p>Shipping to:<br/>${addressLines(o.shippingAddress).map(escapeHtml).join("<br/>")}</p>`) +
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

async function sendOrderConfirmationEmailInner(o: ConfirmationEmailOrder): Promise<void> {
  const num = formatOrderNumber(o.orderId);
  await sendEmailOrThrow({
    to: o.customerEmail,
    subject: `${o.tenantName}: ${o.oversold ? `payment received for order ${num} — item availability issue` : `order ${num} confirmed`}`,
    html: buildOrderConfirmationHtml(o.support === undefined ? { ...o, support: await resolveSupport(o.orderId) } : o),
  });
}

async function sendOversoldStaffAlertEmailInner(params: {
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
async function sendLatePaymentAlertEmailInner(params: {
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

export const sendOrderConfirmationEmail = withOrderEmailContext(sendOrderConfirmationEmailInner);

export const sendOversoldStaffAlertEmail = withOrderEmailContext(sendOversoldStaffAlertEmailInner);

export const sendLatePaymentAlertEmail = withOrderEmailContext(sendLatePaymentAlertEmailInner);

/** SD-305: https://<slug>.<root>/profile/orders/<id>: the authenticated order page (never a signed public link, so no PII in a forwardable URL). */
export function customerOrderUrl(subdomain: string, orderId: string): string {
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const host = root.split(":")[0].toLowerCase();
  const scheme = host === "localhost" || host.endsWith(".localhost") || process.env.NODE_ENV !== "production" ? "http" : "https";
  return `${scheme}://${subdomain}.${root}/profile/orders/${encodeURIComponent(orderId)}`;
}
