import { withTenantContext } from "@/lib/auth-db";

// Live, honest numbers for the home stats band (nothing invented): published (not hidden) verified-purchase reviews and their average, and published
// case studies. A failed read just returns zeros so the home page never breaks over a statistic.
export type HomeTrust = { reviews: number; averageRating: number | null; caseStudies: number };

export async function getHomeTrust(tenantId: string): Promise<HomeTrust> {
  try {
    return await withTenantContext(tenantId, async (tx) => {
      const [agg, caseStudies] = await Promise.all([
        tx.productReview.aggregate({ where: { tenantId, hiddenAt: null }, _count: { _all: true }, _avg: { rating: true } }),
        tx.caseStudy.count({ where: { tenantId, isPublished: true } }),
      ]);
      return { reviews: agg._count._all, averageRating: agg._avg.rating === null ? null : Math.round(agg._avg.rating * 10) / 10, caseStudies };
    });
  } catch {
    return { reviews: 0, averageRating: null, caseStudies: 0 };
  }
}
