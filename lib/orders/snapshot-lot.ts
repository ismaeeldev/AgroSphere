import type { Prisma } from "@prisma/client";

// F-1001 / F-1317: copy each product's CURRENT lot number, regulatory class and approved label onto the order's lines that have no snapshot yet
// (bundle constituents and manual orders included), inside the order-creating transaction, so history proves what was sold and a recall can
// find every order that received a lot.
export async function snapshotLots(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "OrderItem" oi SET
      "lotNumber" = COALESCE(oi."lotNumber", p."lotNumber"),
      "regulatoryClass" = COALESCE(oi."regulatoryClass", p."regulatoryClass"::text),
      "approvedLabelUrl" = COALESCE(oi."approvedLabelUrl", p."approvedLabelUrl"),
      "costPrice" = COALESCE(oi."costPrice", p."costPrice"),
      "lotExpiryDate" = COALESCE(oi."lotExpiryDate", p."stockExpiryDate"),
      "registrationNumber" = COALESCE(oi."registrationNumber", p."registrationNumber")
    FROM "Product" p
    WHERE oi."orderId" = ${orderId} AND oi."productId" = p.id AND (oi."regulatoryClass" IS NULL OR oi."lotNumber" IS NULL OR oi."costPrice" IS NULL OR oi."lotExpiryDate" IS NULL OR oi."registrationNumber" IS NULL)`;
}
