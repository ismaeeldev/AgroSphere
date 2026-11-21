import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { PageHeader } from "@/components/shared/PageHeader";
import { NewTenantForm } from "@/components/platform/tenants/NewTenantForm";
import { BUSINESS_CATEGORIES } from "@/lib/business-categories";

export const metadata = { title: "New tenant | AgroSphere" };

// SRS 2.8: manual tenant creation, platform_owner only (platform_staff is redirected to /super-admin/403).
export default async function NewTenantPage() {
  await guardSettingsPage(["platform_owner"]);
  return (
    <div className="flex flex-col gap-6 max-w-3xl motion-reduce:animate-none animate-in fade-in-50 duration-200">
      <PageHeader
        title="New tenant"
        description="Create a tenant application manually. It enters the normal review queue as pending; approving it creates the owner account and sends the invite."
        breadcrumbs={[
          { label: "Platform", href: "/super-admin" },
          { label: "Tenants", href: "/super-admin/tenants" },
          { label: "New" },
        ]}
      />
      <NewTenantForm categories={[...BUSINESS_CATEGORIES]} />
    </div>
  );
}
