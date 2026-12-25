// Removes the review posted by sfa-review-walk.cjs on sflite and recomputes the rating (throwaway tenant only).
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { recomputeProductRating } = await import("../../lib/reviews/storefront");
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "sflite" }, select: { id: true } });
await withTenantContext(t.id, async (tx) => {
  const rows = await tx.productReview.findMany({ where: { tenantId: t.id, body: { startsWith: "Worked well on my tomatoes" } }, select: { id: true, productId: true } });
  for (const r of rows) {
    await tx.productReview.delete({ where: { id: r.id } });
    await recomputeProductRating(tx, t.id, r.productId);
  }
  console.log("removed", rows.length);
});
await prisma.$disconnect();
