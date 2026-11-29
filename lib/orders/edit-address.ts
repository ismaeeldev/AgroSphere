import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { shippingAddressSchema } from "@/lib/checkout/shared";

// F-244: staff correct the delivery address on a paid order until it ships. Row-locked, validated with the checkout schema, audited with before/after,
// and the cached invoice is marked stale so it is regenerated with the new address.
export const ADDRESS_EDITABLE_STATUSES = ["pending", "payment_confirmed", "payment_confirmed_oversold", "processing"] as const;

export type EditAddressResult =
  | { ok: true }
  | { ok: false; code: "not_found" | "wrong_status" | "validation_error"; message: string };

export async function editOrderAddress(tenantId: string, orderId: string, raw: unknown, actor: { id: string; nameSnapshot: string }): Promise<EditAddressResult> {
  const parsed = shippingAddressSchema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, code: "validation_error", message: parsed.error.issues[0]?.message ?? "Check the address." };
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; addr: unknown }[]>`SELECT status::text AS status, "shippingAddress" AS addr FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const o = rows[0];
    if (!o) return { ok: false as const, code: "not_found" as const, message: "Order not found." };
    if (!(ADDRESS_EDITABLE_STATUSES as readonly string[]).includes(o.status)) return { ok: false as const, code: "wrong_status" as const, message: "The address can only be changed before the order ships." };
    await tx.order.update({ where: { id: orderId }, data: { shippingAddress: parsed.data as never, invoiceStaleAt: new Date() } });
    await tx.orderNote.create({ data: { orderId, authorUserId: actor.id, authorNameSnapshot: actor.nameSnapshot, body: "Delivery address corrected." } });
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action: AUDIT_ACTIONS.ORDER_ADDRESS_CORRECTED, targetType: "Order", targetId: orderId, metadata: { before: o.addr, after: parsed.data } as never } });
    return { ok: true as const };
  });
}
