import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { formatOrderNumber } from "@/lib/orders/transitions";

// F-206: the Stripe Checkout Session expired unpaid (card declined and the tab closed, or abandoned). Tell the signed-in customer plainly that nothing was
// charged and the order did not go through, with a link back to the cart. Sent once (the order is cancelled in the same locked step, a replay finds it cancelled).
export interface CheckoutIncompleteParams { orderId: string; customerEmail: string; customerName: string; tenantName: string; cartUrl: string }

export function buildCheckoutIncompleteEmail(p: CheckoutIncompleteParams): { subject: string; html: string } {
  const num = formatOrderNumber(p.orderId);
  return {
    subject: `${p.tenantName}: your payment did not complete (order ${num})`,
    html:
      `<p>Hi ${escapeHtml(p.customerName)},</p>` +
      `<p>Your payment for order <strong>${escapeHtml(num)}</strong> did not go through, so the order was not placed and you have not been charged.</p>` +
      `<p>Your cart is still saved. <a href="${escapeHtml(p.cartUrl)}">Return to your cart</a> to try again, or use a different card.</p>` +
      `<p>- ${escapeHtml(p.tenantName)}</p>`,
  };
}

export async function sendCheckoutIncompleteEmail(p: CheckoutIncompleteParams): Promise<void> {
  const { subject, html } = buildCheckoutIncompleteEmail(p);
  await sendEmailOrThrow({ to: p.customerEmail, subject, html });
}
