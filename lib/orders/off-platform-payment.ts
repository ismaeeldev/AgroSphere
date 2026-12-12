import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// F-1334: an off-platform order is no longer always "paid in full". Order.offPlatformReceived is what has been received so far; the balance is
// total - received. Further payments are recorded with a note and are audited. Stripe orders never use this (their column stays null).
export const PAYMENT_NOTE_MAX = 500;

export function balanceDue(total: number | string | Prisma.Decimal, received: number | string | Prisma.Decimal | null): number | null {
  if (received === null || received === undefined) return null;
  return Math.round((Number(total) - Number(received)) * 100) / 100;
}

export type RecordPaymentResult =
  | { ok: true; received: number; balance: number }
  | { ok: false; code: "not_found" | "not_off_platform" | "already_paid" | "invalid_amount" | "too_much" | "wrong_status"; message: string };

export async function recordOffPlatformPayment(
  tenantId: string,
  orderId: string,
  amount: number,
  note: string,
  actor: { id: string; nameSnapshot: string },
): Promise<RecordPaymentResult> {
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || cents <= 0) return { ok: false, code: "invalid_amount", message: "Enter an amount greater than zero." };
  // PAY-1 (same rule as the refund route, A-009): a sub-cent amount (10.005) was silently rounded to a different cent than the one typed.
  if (Math.abs(amount * 100 - cents) > 1e-6) return { ok: false, code: "invalid_amount", message: "Enter an amount with at most 2 decimal places." };
  if (note.trim().length === 0 || note.length > PAYMENT_NOTE_MAX) return { ok: false, code: "invalid_amount", message: "Add a short note (how it was paid)." };
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ total: Prisma.Decimal; received: Prisma.Decimal | null; status: string }[]>`
      SELECT total, "offPlatformReceived" AS received, status::text AS status FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const o = rows[0];
    if (!o) return { ok: false as const, code: "not_found" as const, message: "Order not found." };
    if (o.received === null) return { ok: false as const, code: "not_off_platform" as const, message: "This order was paid online; payments are tracked by Stripe." };
    if (["cancelled", "refunded"].includes(o.status)) return { ok: false as const, code: "wrong_status" as const, message: "This order is cancelled or refunded." };
    const balanceCents = Math.round((Number(o.total) - Number(o.received)) * 100);
    if (balanceCents <= 0) return { ok: false as const, code: "already_paid" as const, message: "This order is already paid in full." };
    if (cents > balanceCents) return { ok: false as const, code: "too_much" as const, message: `The balance due is ${(balanceCents / 100).toFixed(2)}; you entered more.` };
    const newReceived = (Math.round(Number(o.received) * 100) + cents) / 100;
    await tx.$executeRaw`UPDATE "Order" SET "offPlatformReceived" = ${newReceived} WHERE id = ${orderId} AND "tenantId" = ${tenantId}`;
    await tx.orderNote.create({ data: { orderId, authorUserId: actor.id, authorNameSnapshot: actor.nameSnapshot, body: `Payment received: ${(cents / 100).toFixed(2)}. ${note.trim()}` } });
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action: AUDIT_ACTIONS.OFFPLATFORM_PAYMENT_RECORDED, targetType: "Order", targetId: orderId, metadata: { amount: (cents / 100).toFixed(2), received: newReceived.toFixed(2) } } });
    return { ok: true as const, received: newReceived, balance: Math.round((Number(o.total) - newReceived) * 100) / 100 };
  });
}
