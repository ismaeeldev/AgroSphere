import type { Prisma } from "@prisma/client";
import { OUTCOME_LOOKBACK_DAYS } from "./config";

// Module 11.3 (step 4) - the write path for DiagnosisRequest.resultingOrderId. Called by the checkout-session
// creation flow (Module 8.2) right after the Order row exists. Pure DB logic with an injectable tx.

export interface LinkParams {
  tenantId: string;
  orderId: string;
  customerId: string;
  /** The guest cookie id of the browser doing the checkout (a diagnosis made before login). */
  anonymousId?: string | null;
  now?: Date;
}

/**
 * If the order's lines include a product from a recent (<= 7 days) diagnosis's recommendedProductIds, for this
 * customer OR this browser's anonymousId, set resultingOrderId on the MOST RECENT matching row. A row already
 * attributed to a different order is left alone. Returns the linked DiagnosisRequest id, or null.
 */
export async function linkDiagnosisToOrder(tx: Prisma.TransactionClient, p: LinkParams): Promise<string | null> {
  const items = await tx.orderItem.findMany({ where: { orderId: p.orderId }, select: { productId: true } });
  const productIds = [...new Set(items.map((i) => i.productId))];
  if (productIds.length === 0) return null;
  const since = new Date((p.now ?? new Date()).getTime() - OUTCOME_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const identity: Prisma.DiagnosisRequestWhereInput[] = [{ userId: p.customerId }];
  if (p.anonymousId) identity.push({ anonymousId: p.anonymousId });
  const match = await tx.diagnosisRequest.findFirst({
    where: {
      tenantId: p.tenantId,
      status: "complete",
      belowConfidenceThreshold: false,
      createdAt: { gte: since },
      recommendedProductIds: { hasSome: productIds },
      OR: identity,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, resultingOrderId: true },
  });
  if (!match) return null;
  if (match.resultingOrderId === p.orderId) return match.id;
  const previous = match.resultingOrderId;
  if (previous) {
    // 16.1 sweep: a previous link to an order that was abandoned/never paid must not block a later real order.
    const prev = await tx.order.findFirst({ where: { id: previous, tenantId: p.tenantId }, select: { status: true, stockDecrementedAt: true } });
    const unpaid = !prev || prev.status === "pending" || prev.status === "payment_failed" || (prev.status === "cancelled" && !prev.stockDecrementedAt);
    if (!unpaid) return null;
  }
  await tx.diagnosisRequest.updateMany({ where: { id: match.id, tenantId: p.tenantId, resultingOrderId: previous }, data: { resultingOrderId: p.orderId } });
  return match.id;
}
