import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { PageHeader } from "@/components/shared/PageHeader";
import { ImportWizardClient } from "@/components/dashboard/products/import/ImportWizardClient";
import { IMPORT_ROLES } from "@/lib/product-import/constants";

// Module 12.1 (SRS 3.14.1) - bulk product CSV import. Products-access roles only.
export default async function ProductImportPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  try {
    await requireRole(session, [...IMPORT_ROLES]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <PageHeader
        title="Import products"
        description="Add many products at once from a CSV file. Valid rows are added immediately; problem rows are skipped and reported."
        breadcrumbs={[{ label: "Products", href: "/dashboard/products" }, { label: "Import" }]}
      />
      <ImportWizardClient />
    </div>
  );
}
