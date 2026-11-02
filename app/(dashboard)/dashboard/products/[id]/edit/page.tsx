import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { PriceBreaksEditor } from "@/components/dashboard/products/PriceBreaksEditor";
import { ProductFormClient } from "@/components/dashboard/products/ProductFormClient";

interface EditProductPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditProductPage({ params }: EditProductPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  const { id } = await params;

  // ProductFormClient self-fetches the product's own data client-side (same client-fetch
  // convention as ProductsListClient/CategoriesGridClient) — this server page's only job is the
  // requireRole gate and resolving the dynamic [id] param.
  return (
    <>
      <ProductFormClient productId={id} />
      <PriceBreaksEditor productId={id} />
    </>
  );
}
