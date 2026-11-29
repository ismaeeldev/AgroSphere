import { snapshotLots } from "@/lib/orders/snapshot-lot";
import { Prisma, type OrderStatus } from "@prisma/client";
import { z } from "zod";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { transitionOrderStatus } from "./state-machine";
import { enqueueOrderStatusNotification } from "./notifications";
import { ORDER_NOTE_MAX_LENGTH } from "./notes";
import { volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";

// Module 6.5 (SRS 3.5.1d) — manual (phone/offline) order entry from /dashboard/orders/new.
// Creates an ordinary Order/OrderItem pair (no parallel data structure) in `pending` — the column
// default; this file never writes status itself. The off-platform "mark as paid" branch then goes
// through the normal state machine (transitionOrderStatus pending -> payment_confirmed, with its
// decrementStock calls) on the SAME transaction, so the order, its items, the payment note and
// the confirmation/stock decrement are all-or-nothing.

const addressSchema = z.object({
  line1: z.string().trim().min(1, "Address line 1 is required.").max(200),
  line2: z.string().trim().max(200).optional().default(""),
  city: z.string().trim().min(1, "City is required.").max(100),
  region: z.string().trim().max(100).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  country: z.string().trim().min(1, "Country is required.").max(100),
  phone: z.string().trim().max(40).optional().default(""),
});

export const manualOrderSchema = z
  .object({
    customer: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("existing"), customerId: z.string().min(1) }),
      z.object({
        mode: z.literal("new"),
        name: z.string().trim().min(1, "Customer name is required.").max(120),
        email: z.string().trim().toLowerCase().email("Enter a valid customer email."),
      }),
    ]),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          quantity: z.number().int("Quantities must be whole numbers.").min(1, "Quantity must be at least 1.").max(100_000),
        })
      )
      .min(1, "Add at least one product."),
    shippingAddress: addressSchema,
    applicatorCredentialRef: z.string().trim().max(200).optional().default(""),
    paymentMethod: z.enum(["payment_link", "off_platform"]),
    paymentNote: z.string().trim().max(ORDER_NOTE_MAX_LENGTH).optional().default(""),
    /** F-1401: staff-entered tax for the order (Stripe Tax does not run for counter/phone orders) and an optional goodwill discount with a reason. */
    taxAmount: z.number().min(0, "Tax cannot be negative.").max(10_000_000).optional().default(0),
    discountAmount: z.number().min(0, "Discount cannot be negative.").max(10_000_000).optional().default(0),
    discountReason: z.string().trim().max(200).optional().default(""),
    /** F-1334: money received now for an off-platform order; omitted = paid in full. The rest is a balance due. */
    amountReceived: z.number().min(0, "Amount received cannot be negative.").max(10_000_000).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.discountAmount > 0 && value.discountReason.length === 0) {
      ctx.addIssue({ code: "custom", path: ["discountReason"], message: "Give a reason for the discount." });
    }
    // SRS 3.5.1d: marking paid off-platform REQUIRES a staff note explaining the payment method.
    if (value.paymentMethod === "off_platform" && value.paymentNote.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["paymentNote"],
        message: "A payment note is required when marking an order as paid off-platform.",
      });
    }
  });

export type ManualOrderInput = z.infer<typeof manualOrderSchema>;

export class ManualOrderError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

const MAX_ORDER_TOTAL = new Prisma.Decimal("99999999.99"); // Decimal(10,2) column ceiling
const MAX_LINE_QUANTITY = 100_000;

export async function createManualOrder(params: {
  tenantId: string;
  input: ManualOrderInput;
  actor: { id: string; nameSnapshot: string };
  /** Optional client-supplied Idempotency-Key: a repeat within 24h returns the first order. */
  idempotencyKey?: string | null;
}): Promise<{ orderId: string; status: OrderStatus; paymentLink: null; paymentLinkPending: boolean }> {
  const { tenantId, input, actor } = params;
  const idempotencyKey = params.idempotencyKey?.trim().slice(0, 200) || null;

  // Payment-link generation is not implemented: creating such an order would leave it `pending`
  // forever with no link. Only offline / paid-off-platform orders are accepted until it exists.
  if (input.paymentMethod === "payment_link") {
    throw new ManualOrderError(
      "payment_link_unavailable",
      "Payment links are not available yet. Record the order as paid off-platform instead."
    );
  }

  // Merge duplicate product lines into one line per product.
  const qtyByProduct = new Map<string, number>();
  for (const item of input.items) {
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
  }
  for (const q of qtyByProduct.values()) {
    if (q > MAX_LINE_QUANTITY) {
      throw new ManualOrderError("quantity_too_large", `Quantity per product can't exceed ${MAX_LINE_QUANTITY}.`);
    }
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    // ---- Idempotency: serialise on the key, then replay the first order if it already exists ----
    if (idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`manual-order:${tenantId}:${idempotencyKey}`}))`;
      const prior = await tx.auditLog.findFirst({
        where: {
          tenantId,
          action: AUDIT_ACTIONS.ORDER_CREATED_MANUALLY,
          actorUserId: actor.id,
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          metadata: { path: ["idempotencyKey"], equals: idempotencyKey },
        },
        select: { targetId: true },
      });
      if (prior?.targetId) {
        const existingOrder = await tx.order.findFirst({ where: { id: prior.targetId, tenantId }, select: { id: true, status: true } });
        if (existingOrder) return { orderId: existingOrder.id, status: existingOrder.status, changed: false };
      }
    }

    // ---- Customer: select existing, or create inline -------------------------------------
    let customerId: string;
    if (input.customer.mode === "existing") {
      const customer = await tx.user.findFirst({
        where: { id: input.customer.customerId, tenantId, roles: { has: "customer" } },
        select: { id: true, isBlocked: true },
      });
      if (!customer) throw new ManualOrderError("customer_not_found", "That customer could not be found.", 404);
      // A block means "no new orders" - staff entering one on the customer's behalf must not sidestep it.
      if (customer.isBlocked) {
        throw new ManualOrderError("customer_blocked", "This customer is blocked from placing orders. Unblock them on the Customers page first.", 409);
      }
      customerId = customer.id;
    } else {
      const existing = await tx.user.findFirst({
        where: { tenantId, email: { equals: input.customer.email, mode: "insensitive" } },
        select: { id: true, roles: true },
      });
      if (existing) {
        throw new ManualOrderError(
          "customer_exists",
          existing.roles.includes("customer")
            ? "A customer with this email already exists — select them from the list instead."
            : "This email belongs to a staff account and can't be used for a customer.",
          409
        );
      }
      const created = await tx.user.create({
        data: { tenantId, roles: ["customer"], name: input.customer.name, email: input.customer.email },
        select: { id: true },
      });
      customerId = created.id;
    }

    // ---- Products: live, tenant-owned, priced server-side (never trust client prices) ----
    const products = await tx.product.findMany({
      where: { id: { in: [...qtyByProduct.keys()] }, tenantId, archivedAt: null, isActive: true },
      select: { id: true, name: true, price: true, currency: true, requiresApplicatorCredential: true, priceBreaks: true },
    });
    if (products.length !== qtyByProduct.size) {
      throw new ManualOrderError("product_unavailable", "One or more selected products are no longer available.");
    }
    const currencies = new Set(products.map((p) => p.currency));
    if (currencies.size > 1) {
      throw new ManualOrderError("mixed_currency", "All products in one order must share the same currency.");
    }
    const currency = products[0].currency;
    if (products.some((p) => p.requiresApplicatorCredential) && input.applicatorCredentialRef.length === 0) {
      throw new ManualOrderError(
        "applicator_credential_required",
        "This order includes a restricted product — an applicator license reference is required."
      );
    }

    // F-1401: the same volume price tiers the website gives (Standard+), so a phone order for 50 bags is not charged list price.
    const planRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    const volumeEnabled = planRow?.plan === "standard" || planRow?.plan === "business";
    let subtotal = new Prisma.Decimal(0);
    const itemsData = products.map((p) => {
      const quantity = qtyByProduct.get(p.id)!;
      const tier = volumeUnitPriceOrNull(Number(p.price), p.priceBreaks, quantity, volumeEnabled);
      const unit = tier !== null ? new Prisma.Decimal(tier.toFixed(2)) : p.price;
      subtotal = subtotal.add(unit.mul(quantity));
      return { productId: p.id, name: p.name, price: unit, quantity };
    });
    // Counter/phone orders do not run Stripe Tax: the tax is entered by staff (default 0) and an optional goodwill discount needs a reason.
    const tax = new Prisma.Decimal(Number(input.taxAmount ?? 0).toFixed(2));
    const discount = new Prisma.Decimal(Number(input.discountAmount ?? 0).toFixed(2));
    if (discount.greaterThan(subtotal)) throw new ManualOrderError("discount_too_large", "The discount cannot be more than the order subtotal.");
    const total = subtotal.sub(discount).add(tax);
    // Order.total/subtotal are Decimal(10,2): reject instead of letting Postgres overflow into a 500.
    if (total.greaterThan(MAX_ORDER_TOTAL)) {
      throw new ManualOrderError("total_too_large", `The order total can't exceed ${MAX_ORDER_TOTAL.toFixed(2)}.`);
    }
    // Off-platform orders have no PaymentIntent, so the platform takes no application fee.
    const applicationFeeAmount = new Prisma.Decimal(0);

    const order = await tx.order.create({
      data: {
        tenantId,
        customerId,
        subtotal,
        tax,
        total,
        discountAmount: discount,
        ...(input.paymentMethod === "off_platform" ? { offPlatformReceived: input.amountReceived === undefined ? total : new Prisma.Decimal(Math.min(input.amountReceived, Number(total)).toFixed(2)) } : {}),
        currency,
        applicationFeeAmount,
        shippingAddress: input.shippingAddress,
        applicatorCredentialRef: input.applicatorCredentialRef || null,
        items: { create: itemsData },
      },
      select: { id: true },
    });
    await snapshotLots(tx, order.id); // F-1001

    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.nameSnapshot,
        tenantId,
        action: AUDIT_ACTIONS.ORDER_CREATED_MANUALLY,
        targetType: "Order",
        targetId: order.id,
        metadata: { paymentMethod: input.paymentMethod, itemCount: itemsData.length, ...(tax.greaterThan(0) ? { tax: tax.toString() } : {}), ...(discount.greaterThan(0) ? { discount: discount.toString(), discountReason: input.discountReason } : {}), ...(idempotencyKey ? { idempotencyKey } : {}) },
      },
    });

    if (input.paymentMethod === "payment_link") {
      // Module 8 placeholder: Stripe-hosted payment link generation does not exist yet. The order
      // stays `pending`; the detail page labels it "payment link pending Stripe setup". Module 8
      // must generate + send the link here (after commit) — flagged as a cross-module retest.
      return { orderId: order.id, status: "pending" as OrderStatus, changed: false };
    }

    // Off-platform payment: the payment note becomes the order's FIRST internal note, then the
    // normal state machine confirms payment — stock decrements (or oversold) exactly as a
    // webhook-confirmed self-checkout would. Manual confirmation stands in for the Stripe webhook
    // here (SRS 3.5.1d), hence the system-column initiator.
    await tx.orderNote.create({
      data: {
        orderId: order.id,
        authorUserId: actor.id,
        authorNameSnapshot: actor.nameSnapshot,
        body: input.paymentNote,
      },
    });
    const transition = await transitionOrderStatus(
      order.id,
      "payment_confirmed",
      { initiator: "system", actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId },
      tx
    );
    if (!transition.success || !transition.status) {
      throw new ManualOrderError("transition_failed", transition.message ?? "Could not confirm payment.", 409);
    }
    return { orderId: order.id, status: transition.status, changed: transition.changed === true };
  });

  // transitionOrderStatus ran on OUR tx, so it did not notify — we do, now that it's committed.
  if (result.changed) {
    await enqueueOrderStatusNotification({ orderId: result.orderId, tenantId, status: result.status });
  }
  return {
    orderId: result.orderId,
    status: result.status,
    paymentLink: null,
    paymentLinkPending: false, // payment_link orders are rejected up front (not implemented)
  };
}
