import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { ProductsListClient } from "@/components/dashboard/products/ProductsListClient";

// Module 6.4 — per-page requireRole RE-CHECK, same pattern as /dashboard/categories (6.3) and
// /dashboard/staff (6.1). The layout's own guardDashboardRoute call admits all Dashboard roles
// through to the shell; THIS page is a stricter subset (product_manager/tenant_owner/
// tenant_admin only) per SRS 3.3's role table.
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[]; stock?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  // `?category={id}` — the destination of 6.3's delete-blocked dialog link. An unknown/foreign id
  // simply filters to zero rows (filtering is over this tenant's own RLS-scoped product list).
  const { category, stock } = await searchParams;
  // Module 12.2: `?stock=low_stock` is the low-stock banner's destination.
  const initialStockFilter = stock === "low_stock" ? ("low_stock" as const) : undefined;
  const initialCategoryId = typeof category === "string" && category ? category : undefined;

  // key: a client-side navigation between /dashboard/products?category=X and plain
  // /dashboard/products re-renders this page without remounting the client component, so its
  // useState-seeded filter would otherwise stay stuck on the previous ?category value.
  return <ProductsListClient key={`${initialCategoryId ?? "all"}:${initialStockFilter ?? ""}`} initialCategoryId={initialCategoryId} initialStockFilter={initialStockFilter} />;
}
