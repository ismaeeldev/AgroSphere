import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ProductsListClient } from "@/components/dashboard/products/ProductsListClient";
import { listQueryFor, prefetchList, toSearchParams } from "@/lib/dashboard/prefetch-list";

// Module 6.4 — per-page requireRole RE-CHECK, same pattern as /dashboard/categories (6.3) and
// /dashboard/staff (6.1). The layout's own guardDashboardRoute call admits all Dashboard roles
// through to the shell; THIS page is a stricter subset (product_manager/tenant_owner/
// tenant_admin only) per SRS 3.3's role table.
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/products"));

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    await redirectForGuardError(err);
  }

  // `?category={id}` — the destination of 6.3's delete-blocked dialog link. An unknown/foreign id
  // simply filters to zero rows (filtering is over this tenant's own RLS-scoped product list).
  const rawParams = await searchParams;
  const { category, stock } = rawParams;
  // Module 12.2: `?stock=low_stock` is the low-stock banner's destination.
  const initialStockFilter = stock === "low_stock" ? ("low_stock" as const) : undefined;
  const initialCategoryId = typeof category === "string" && category ? category : undefined;

  // key: a client-side navigation between /dashboard/products?category=X and plain
  // /dashboard/products re-renders this page without remounting the client component, so its
  // useState-seeded filter would otherwise stay stuck on the previous ?category value.
  // Server-first first page (same route handler, same caps); the client skips its first fetch when the query matches.
  const initial = await prefetchList(
    "/api/dashboard/products",
    listQueryFor(toSearchParams(rawParams), { sorts: ["name", "price", "stock"], statuses: ["active", "inactive", "archived"], defaultSort: null }, ["category", "stock", "regulatory"]),
    () => import("@/app/api/dashboard/products/route"),
  );
  return <ProductsListClient initial={initial} key={`${initialCategoryId ?? "all"}:${initialStockFilter ?? ""}`} initialCategoryId={initialCategoryId} initialStockFilter={initialStockFilter} />;
}
