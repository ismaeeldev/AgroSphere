import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { tenantHost } from "@/lib/tenant-host";
import { TenantEditCard } from "@/components/platform/tenants/TenantEditCard";
import { PageHeader } from "@/components/shared/PageHeader";

export const metadata = { title: "Edit tenant | AgroSphere" };

// SRS 2.2.1a / 2.8: dedicated edit route, platform_owner ONLY (a platform_staff session is redirected to /super-admin/403 before
// anything renders; the update API re-checks the role server-side). Pending applications go through approve/reject instead.
export default async function EditTenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await guardSettingsPage(["platform_owner"]);
  const t = await prisma.tenant.findUnique({
    where: { id },
    select: {
      id: true, name: true, subdomain: true, businessCategory: true, businessRegistrationNumber: true, plan: true, status: true,
      customPriceOverride: true, customPriceOverrideReason: true, hardDeletedAt: true,
    },
  });
  if (!t || t.hardDeletedAt) notFound();
  return (
    <div className="flex flex-col gap-6 max-w-3xl motion-reduce:animate-none animate-in fade-in-50 duration-200">
      <PageHeader
        title={`Edit ${t.name}`}
        breadcrumbs={[
          { label: "Platform", href: "/super-admin" },
          { label: "Tenants", href: "/super-admin/tenants" },
          { label: t.name, href: `/super-admin/tenants/${t.id}` },
          { label: "Edit" },
        ]}
      />
      {t.status === "pending" ? (
        <p className="rounded-lg border p-4 text-sm">Pending applications are reviewed on the tenant detail page (approve / reject), not edited here.</p>
      ) : (
        <TenantEditCard
          tenantId={t.id}
          name={t.name}
          subdomain={t.subdomain}
          host={tenantHost(t.subdomain)}
          businessCategory={t.businessCategory}
          businessRegistrationNumber={t.businessRegistrationNumber}
          plan={t.plan}
          customPriceOverride={t.customPriceOverride ? Number(t.customPriceOverride) : null}
          customPriceOverrideReason={t.customPriceOverrideReason}
          canEdit
        />
      )}
    </div>
  );
}
