import type { OrderStatus } from "@prisma/client";
import { inngest } from "@/lib/inngest/client";
import { withTenantContext } from "@/lib/auth-db";
import { sendOrderStatusEmail, sendStaffOrderAlertEmail } from "@/lib/notifications/orders";

// Module 6.5 (SRS 3.5.2) — customer email on every order status transition, and staff alerts for
// customer self-cancellation / failed refunds. Resend + Inngest, the same pattern as Module 5.5's
// tenant-deletion-export job: the request path only ENQUEUES an event after its DB transaction
// commits (lib/orders/notifications.ts); the email itself is sent here, in a step.run() so an
// Inngest retry after a successful send never re-sends.
//
// Deduplication is two-layered: (1) transitionOrderStatus never emits an event for a same-status
// no-op, and (2) every event carries a deterministic Inngest event `id`
// (`order-status:<orderId>:<status>`), which Inngest de-duplicates natively — a retried request
// that somehow enqueues the same transition twice produces ONE email. Module 8's webhook
// idempotency (StripeWebhookEvent) sits in front of this for webhook-driven transitions.
//
// Every DB read goes through withTenantContext — Order/User are RLS-scoped, and a bare prisma
// query here would silently see zero rows.

export const orderStatusChangedEmail = inngest.createFunction(
  {
    id: "order-status-changed-email",
    name: "Order — customer status-change email",
    triggers: [{ event: "order/status-changed.v1" }],
  },
  async ({ event, step }) => {
    const { orderId, tenantId, status } = event.data as { orderId: string; tenantId: string; status: OrderStatus };

    const ctx = await step.run("load-order", () =>
      withTenantContext(tenantId, async (tx) => {
        const order = await tx.order.findFirst({
          where: { id: orderId, tenantId },
          select: { id: true, trackingNumber: true, trackingCarrier: true, customer: { select: { email: true, name: true } }, tenant: { select: { name: true } } },
        });
        return order;
      })
    );
    if (!ctx) return { skipped: "order_not_found" };

    await step.run("send-email", () =>
      sendOrderStatusEmail({
        customerEmail: ctx.customer.email,
        customerName: ctx.customer.name,
        tenantName: ctx.tenant.name,
        orderId,
        status,
        trackingNumber: ctx.trackingNumber,
        trackingCarrier: ctx.trackingCarrier,
      })
    );
    return { sent: true, orderId, status };
  }
);

export const orderStaffAlertEmail = inngest.createFunction(
  {
    id: "order-staff-alert-email",
    name: "Order — staff alert email",
    triggers: [{ event: "order/staff-alert.v1" }],
  },
  async ({ event, step }) => {
    const { orderId, tenantId, kind, detail } = event.data as {
      orderId: string;
      tenantId: string;
      kind: "customer_cancelled" | "refund_failed" | "new_order";
      detail?: string;
    };

    const ctx = await step.run("load-recipients", () =>
      withTenantContext(tenantId, async (tx) => {
        const [tenant, staff] = await Promise.all([
          tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
          tx.user.findMany({
            where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager"] } },
            select: { email: true },
          }),
        ]);
        return { tenantName: tenant?.name ?? "Your store", staffEmails: staff.map((s) => s.email) };
      })
    );

    await step.run("send-email", () =>
      sendStaffOrderAlertEmail({ staffEmails: ctx.staffEmails, tenantName: ctx.tenantName, orderId, kind, detail })
    );
    return { sent: true, recipients: ctx.staffEmails.length };
  }
);
