import type { Prisma } from "@prisma/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { actorNameSnapshotOf } from "@/lib/orders/notes";

// Module 16.3 (SRS 3.14.11) - the catalog mutations the tenant audit view is specified to answer ("who changed a
// price, who deleted a product"). Written INSIDE the mutation's own transaction, so a product change and its
// audit row commit or roll back together (no unaudited change, no audit row for a change that never happened).

export type ProductAuditActor = { id: string; name?: string | null; email?: string | null };
type ProductAuditAction =
  | typeof AUDIT_ACTIONS.PRODUCT_CREATED
  | typeof AUDIT_ACTIONS.PRODUCT_PRICE_CHANGED
  | typeof AUDIT_ACTIONS.PRODUCT_ARCHIVED
  | typeof AUDIT_ACTIONS.PRODUCT_DELETED;

export async function auditProductEvents(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actor: ProductAuditActor,
  action: ProductAuditAction,
  products: { id: string; name: string; metadata?: Prisma.InputJsonObject }[],
): Promise<void> {
  if (products.length === 0) return;
  await tx.auditLog.createMany({
    data: products.map((p) => ({
      actorUserId: actor.id,
      actorNameSnapshot: actorNameSnapshotOf(actor),
      tenantId,
      action,
      targetType: "Product",
      targetId: p.id,
      metadata: { productName: p.name, ...(p.metadata ?? {}) },
    })),
  });
}
