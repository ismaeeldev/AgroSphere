import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { formatOrderNumber } from "@/lib/orders/transitions";
import { sendIndividually, emailIdempotencyKey } from "@/lib/notifications/send-individually";
import { withOrderEmailContext } from "@/lib/demo/order-context";

// Module 8.5 — refund (customer) and dispute (tenant staff) emails. Plain functions over
// sendEmailOrThrow, same shape as lib/notifications/order-confirmation.ts. Callers send strictly
// AFTER the database commit, each in its own try/catch.

function money(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" });

export interface RefundEmailParams {
  orderId: string;
  customerEmail: string;
  customerName: string;
  tenantName: string;
  currency: string;
  refundAmount: number; // this refund (major units)
  totalRefunded: number; // cumulative
  orderTotal: number;
  fullRefund: boolean;
  initiatedBy: "staff" | "customer" | "system" | "external";
}

export function buildRefundEmail(p: RefundEmailParams): { subject: string; html: string } {
  const num = formatOrderNumber(p.orderId);
  const subject = `${p.tenantName}: ${p.fullRefund ? "full" : "partial"} refund for order ${num}`;
  const html =
    `<p>Hi ${escapeHtml(p.customerName)},</p>` +
    `<p>${escapeHtml(p.initiatedBy === "customer" ? "As requested, your order was cancelled and refunded." : p.initiatedBy === "system" ? "Your payment reached us after this order was no longer open, so it has been refunded automatically in full." : `${p.tenantName} has issued you a ${p.fullRefund ? "full" : "partial"} refund.`)}</p>` +
    `<p>Order: <strong>${escapeHtml(num)}</strong><br/>` +
    `Refund amount: <strong>${escapeHtml(money(p.refundAmount, p.currency))}</strong><br/>` +
    (p.fullRefund
      ? `Order total: ${escapeHtml(money(p.orderTotal, p.currency))} (fully refunded)</p>`
      : `Refunded so far: ${escapeHtml(money(p.totalRefunded, p.currency))} of ${escapeHtml(money(p.orderTotal, p.currency))}</p>`) +
    `<p>The money returns to your original payment method; your bank may take 5-10 business days to show it.</p>` +
    `<p>- ${escapeHtml(p.tenantName)}</p>`;
  return { subject, html };
}

async function sendRefundEmailInner(p: RefundEmailParams): Promise<void> {
  const { subject, html } = buildRefundEmail(p);
  await sendEmailOrThrow({ to: p.customerEmail, subject, html, idempotencyKey: emailIdempotencyKey(p.customerEmail, subject, html) });
}

export interface DisputeEmailParams {
  staffEmails: string[];
  tenantName: string;
  orderId: string;
  kind: "opened" | "won" | "lost" | "reminder_3d" | "reminder_1d";
  amount: number | null;
  currency: string;
  reason: string | null;
  evidenceDueBy: Date | null;
}

export function buildDisputeEmail(p: DisputeEmailParams): { subject: string; html: string } {
  const num = formatOrderNumber(p.orderId);
  const amt = p.amount === null ? "" : ` (${money(p.amount, p.currency)})`;
  if (p.kind === "reminder_3d" || p.kind === "reminder_1d") {
    const when = p.kind === "reminder_1d" ? "less than 24 hours" : "3 days";
    return {
      subject: `${p.tenantName}: dispute evidence due in ${p.kind === "reminder_1d" ? "under 24 hours" : "3 days"} (order ${num})`,
      html:
        `<p><strong>Reminder:</strong> the evidence deadline for the payment dispute on order <strong>${escapeHtml(num)}</strong>${escapeHtml(amt)} is in ${when}.</p>` +
        (p.evidenceDueBy ? `<p><strong>Respond in your Stripe dashboard by ${escapeHtml(dateFmt.format(p.evidenceDueBy))} UTC.</strong> A missed deadline is lost automatically.</p>` : "") +
        `<p>You can see it under Finance &gt; Disputes &amp; chargebacks. AgroSphere cannot respond on your behalf.</p>`,
    };
  }
  if (p.kind === "opened") {
    return {
      subject: `${p.tenantName}: payment dispute opened on order ${num}${p.evidenceDueBy ? " - response needed" : ""}`,
      html:
        `<p>A customer's bank has opened a dispute (chargeback) on order <strong>${escapeHtml(num)}</strong>${escapeHtml(amt)}.</p>` +
        (p.reason ? `<p>Reason: ${escapeHtml(p.reason.replace(/_/g, " "))}</p>` : "") +
        (p.evidenceDueBy
          ? `<p><strong>Respond in your Stripe dashboard by ${escapeHtml(dateFmt.format(p.evidenceDueBy))} UTC.</strong> A missed deadline is lost automatically.</p>`
          : "") +
        `<p>You can see it under Finance &gt; Disputes &amp; chargebacks. AgroSphere cannot respond on your behalf.</p>`,
    };
  }
  return {
    subject: `${p.tenantName}: dispute on order ${num} ${p.kind === "won" ? "resolved in your favour" : "lost"}`,
    html:
      p.kind === "won"
        ? `<p>The dispute on order <strong>${escapeHtml(num)}</strong>${escapeHtml(amt)} was <strong>won</strong>. The dispute is closed and no revenue is lost.</p>`
        : `<p>The dispute on order <strong>${escapeHtml(num)}</strong>${escapeHtml(amt)} was <strong>lost</strong>. The order is no longer counted as revenue in your Finance reports. The disputed amount and Stripe's dispute fee are debited by Stripe from the platform account; AgroSphere will contact you if any of it is recovered from your account.</p>`,
  };
}

async function sendDisputeEmailInner(p: DisputeEmailParams): Promise<void> {
  if (p.staffEmails.length === 0) return;
  const { subject, html } = buildDisputeEmail(p);
  await sendIndividually(p.staffEmails, subject, html, { idempotent: true }); // retried by the outbox: never re-mail a recipient who already got it
}

// F-3607: a refund we e-mailed as issued later failed (or was cancelled). The customer is told it did not go through.
export interface RefundFailedEmailParams {
  orderId: string;
  /** Stripe refund id: two different refunds of the same amount that fail on one order must each notify the customer. */
  refundId?: string;
  customerEmail: string;
  customerName: string;
  tenantName: string;
  currency: string;
  refundAmount: number; // major units
}

export function buildRefundFailedEmail(p: RefundFailedEmailParams): { subject: string; html: string } {
  const num = formatOrderNumber(p.orderId);
  const subject = `${p.tenantName}: refund for order ${num} could not be completed`;
  const html =
    `<p>Hi ${escapeHtml(p.customerName)},</p>` +
    `<p>Earlier we told you a refund of <strong>${escapeHtml(money(p.refundAmount, p.currency))}</strong> for order <strong>${escapeHtml(num)}</strong> had been issued. It did not go through, so this money has not been returned to you.</p>` +
    `<p>Please contact ${escapeHtml(p.tenantName)} about this order. They can arrange the refund again.</p>` +
    `<p>- ${escapeHtml(p.tenantName)}</p>`;
  return { subject, html };
}

async function sendRefundFailedEmailInner(p: RefundFailedEmailParams): Promise<void> {
  const { subject, html } = buildRefundFailedEmail(p);
  await sendEmailOrThrow({ to: p.customerEmail, subject, html, idempotencyKey: p.refundId ? `rf:${p.refundId}:${p.customerEmail.toLowerCase()}`.slice(0, 256) : emailIdempotencyKey(p.customerEmail, subject, html) });
}

// PAY-11: run inside the order's tenant email context so the central Resend patch redirects DEMO tenants and applies the per-tenant daily cap (same as order-confirmation.ts).
export const sendRefundEmail = withOrderEmailContext(sendRefundEmailInner);
export const sendDisputeEmail = withOrderEmailContext(sendDisputeEmailInner);
export const sendRefundFailedEmail = withOrderEmailContext(sendRefundFailedEmailInner);
