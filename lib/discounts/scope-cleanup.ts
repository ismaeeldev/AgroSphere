import type { Prisma } from "@prisma/client";

/**
 * F-2115: Discount.scopeIds has no foreign key, so deleting a scoped product/category would leave a dead id behind and the code would
 * silently apply to nothing. Runs in the delete's own transaction: removes the id from every discount's scope and switches a discount
 * off when its scope becomes empty (an empty list would otherwise be a code that matches no item). Returns the affected discount ids.
 */
export async function removeIdFromDiscountScopes(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE "Discount"
    SET "scopeIds" = array_remove("scopeIds", ${id}),
        "isActive" = CASE WHEN cardinality(array_remove("scopeIds", ${id})) = 0 THEN false ELSE "isActive" END
    WHERE "tenantId" = ${tenantId} AND "scope" <> 'store_wide' AND ${id} = ANY("scopeIds")
    RETURNING "id"`;
  return rows.map((r) => r.id);
}
