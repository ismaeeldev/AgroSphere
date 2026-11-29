import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { ReviewsListClient } from "@/components/dashboard/reviews/ReviewsListClient";

// SRS 3.15 route /dashboard/reviews (3.3.3 Reviews Moderation): tenant_owner / tenant_admin / product_manager.
// A cross-product index of reviews (GET /api/dashboard/reviews: search, status, rating, sort, paging in the URL) with inline
// hide / restore / reply / delete. Those actions call /api/dashboard/products/[id]/reviews/..., which re-run the same role guard.
const REVIEW_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

export const metadata = { title: "Reviews | AgroSphere" };

export default async function ReviewsIndexPage() {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  try {
    await guardDashboardRoute([...REVIEW_ROLES], tenantId, undefined, undefined, "GET", "/dashboard/products");
  } catch (err) {
    return redirectForGuardError(err);
  }
  return <ReviewsListClient timezone={await getTenantTimezone(tenantId)} />;
}
