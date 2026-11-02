import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { ProductFormClient } from "@/components/dashboard/products/ProductFormClient";

export default async function NewProductPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ["product_manager", "tenant_owner", "tenant_admin"]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  return <ProductFormClient />;
}
