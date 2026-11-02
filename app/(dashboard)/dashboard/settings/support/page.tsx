import { guardCustomersPage } from "@/lib/customers/page-guard";
import { SUPPORT_SETTINGS_PATH } from "@/lib/customers/shared";
import { SupportSettingsClient } from "@/components/dashboard/customers/SupportSettingsClient";
import { LowStockDigestCard } from "@/components/dashboard/settings/LowStockDigestCard";

// Module 9.4 (SRS 3.9.1) - the tenant's support contact. tenant_owner / tenant_admin only.
export default async function SupportSettingsPage() {
  await guardCustomersPage(SUPPORT_SETTINGS_PATH);
  return (
    <div className="flex flex-col gap-6">
      <SupportSettingsClient />
      <LowStockDigestCard />
    </div>
  );
}
