import type { OrderStatus } from "@prisma/client";
import { withOrderEmailContext } from "@/lib/demo/order-context";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { ORDER_STATUS_LABELS, formatOrderNumber } from "@/lib/orders/transitions";

// Module 6.5 — order email bodies. Same shape as lib/notifications/tenant-applicant.ts (5.2) /
// tenant-deletion.ts (5.5): plain functions over sendEmailOrThrow (which converts Resend's
// resolved `{ error }` into a thrown Error), every interpolated value escaped. Only ever called
// from the Inngest functions in lib/inngest/functions/order-notifications.ts — never inline from a
// request handler or from inside a DB transaction.

const CUSTOMER_STATUS_COPY: Partial<Record<OrderStatus, string>> = {
  payment_confirmed: "We've received your payment and your order is confirmed.",
  payment_confirmed_oversold:
    "We've received your payment, but one or more items are currently out of stock. The store will contact you shortly about next steps.",
  payment_failed: "Your payment could not be completed. Please try again or contact the store.",
  processing: "Your order is being prepared.",
  shipped: "Your order is on its way.",
  delivered: "Your order has been delivered. Thank you for shopping with us!",
  cancelled: "Your order has been cancelled.",
  refunded: "Your order has been refunded.",
  disputed: "A payment dispute has been opened for your order. The store will be in touch.",
};

/** SD-319 (exported for tests): the tracking line of the shipped email; every value escaped. */
export function trackingHtml(status: OrderStatus, number?: string | null, carrier?: string | null): string {
  if (status !== "shipped" || !number) return "";
  return `<p>Tracking number: <strong>${escapeHtml(number)}</strong>${carrier ? ` (${escapeHtml(carrier)})` : ""}</p>`;
}

async function sendOrderStatusEmailInner(params: {
  customerEmail: string;
  customerName: string;
  tenantName: string;
  orderId: string;
  status: OrderStatus;
  /** SD-319: shown on the shipped email when staff entered one. */
  trackingNumber?: string | null;
  trackingCarrier?: string | null;
}): Promise<void> {
  const { customerEmail, customerName, tenantName, orderId, status } = params;
  const orderNumber = formatOrderNumber(orderId);
  const copy = CUSTOMER_STATUS_COPY[status] ?? `Your order status is now: ${ORDER_STATUS_LABELS[status]}.`;
  // F-1097: the delivered email carries the invoice PDF. Best effort: if it cannot be rendered the status email still goes out, pointing to the order page.
  let attachments: { filename: string; content: Buffer }[] | undefined;
  if (status === "delivered") {
    try {
      const inv = await (await import("@/lib/orders/generate-invoice")).renderInvoiceBuffer(orderId);
      if (inv) attachments = [{ filename: inv.filename, content: inv.pdf }];
    } catch (err) {
      console.error("[order-email] invoice attachment skipped:", err instanceof Error ? err.message : err);
    }
  }
  await sendEmailOrThrow({
    to: customerEmail,
    ...(attachments ? { attachments } : {}),
    subject: `${tenantName}: order ${orderNumber} — ${ORDER_STATUS_LABELS[status]}`,
    html:
      `<p>Hi ${escapeHtml(customerName)},</p>` +
      `<p>${escapeHtml(copy)}</p>` +
      `<p>Order: <strong>${escapeHtml(orderNumber)}</strong><br/>Status: <strong>${escapeHtml(ORDER_STATUS_LABELS[status])}</strong></p>` +
      trackingHtml(status, params.trackingNumber, params.trackingCarrier) +
      (attachments ? `<p>Your invoice is attached (PDF).</p>` : "") +
      `<p>— ${escapeHtml(tenantName)}</p>`,
  });
}

async function sendStaffOrderAlertEmailInner(params: {
  staffEmails: string[];
  tenantName: string;
  orderId: string;
  kind: "customer_cancelled" | "refund_failed" | "new_order";
  detail?: string;
}): Promise<void> {
  const { staffEmails, tenantName, orderId, kind, detail } = params;
  if (staffEmails.length === 0) return;
  const orderNumber = formatOrderNumber(orderId);
  const subject =
    kind === "new_order"
      ? `New paid order ${orderNumber}`
      : kind === "customer_cancelled"
        ? `Order ${orderNumber} was cancelled by the customer`
        : `Action needed: refund failed for order ${orderNumber}`;
  const body =
    kind === "new_order"
      ? `<p>A customer has paid for order <strong>${escapeHtml(orderNumber)}</strong>. Open your dashboard to review it and start fulfilment.</p>`
      : kind === "customer_cancelled"
      ? `<p>The customer cancelled order <strong>${escapeHtml(orderNumber)}</strong> from their profile. Any payment was refunded and stock has been restored automatically.</p>`
      : `<p>A refund attempt for order <strong>${escapeHtml(orderNumber)}</strong> failed, so the cancellation was NOT completed and the order was returned to its previous status.</p>` +
        (detail ? `<p>Detail: ${escapeHtml(detail)}</p>` : "") +
        `<p>Please follow up with the customer and resolve the payment manually.</p>`;
  await sendEmailOrThrow({
    to: staffEmails,
    subject: `${tenantName}: ${subject}`,
    html: body,
  });
}

export const sendOrderStatusEmail = withOrderEmailContext(sendOrderStatusEmailInner);

export const sendStaffOrderAlertEmail = withOrderEmailContext(sendStaffOrderAlertEmailInner);
