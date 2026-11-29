import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { headers } from "next/headers";
import { StockWatchBadge } from "@/components/dashboard/products/StockWatchBadge";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError } from "@/lib/dashboard-page-redirect";
import { withTenantContext } from "@/lib/auth-db";
import { requireRole } from "@/lib/guards/require-role";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { PriceBreaksEditor } from "@/components/dashboard/products/PriceBreaksEditor";
import { ProductFormClient } from "@/components/dashboard/products/ProductFormClient";

interface EditProductPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditProductPage({ params }: EditProductPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl(`/dashboard/products/${(await params).id}/edit`));

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    await redirectForGuardError(err);
  }

  const { id } = await params;
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  // ProductFormClient self-fetches the product's own data client-side (same client-fetch
  // convention as ProductsListClient/CategoriesGridClient) — this server page's only job is the
  // requireRole gate and resolving the dynamic [id] param.
  // A deleted / foreign id must not render stock-watch and pricing panels around an empty form: the form shows
  // its own "Product not found" state, alone.
  const exists = tenantId
    ? await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { id, tenantId }, select: { id: true } })).then(Boolean, () => true)
    : true;

  // Review dates render in the tenant's timezone (UTC when it cannot be read).
  const timezone = tenantId ? await getTenantTimezone(tenantId).catch(() => "UTC") : "UTC";

  return (
    <>
      {exists && <StockWatchBadge tenantId={tenantId} productId={id} />}
      <ProductFormClient productId={id} timezone={timezone} />
      {exists && <PriceBreaksEditor productId={id} />}
    </>
  );
}
