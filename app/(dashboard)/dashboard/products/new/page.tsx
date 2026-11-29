import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { ProductFormClient } from "@/components/dashboard/products/ProductFormClient";

export default async function NewProductPage() {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    await redirectForGuardError(err);
  }

  return <ProductFormClient />;
}
