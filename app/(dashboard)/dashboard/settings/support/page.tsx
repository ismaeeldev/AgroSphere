import { guardCustomersPage } from "@/lib/customers/page-guard";
import { SUPPORT_SETTINGS_PATH } from "@/lib/customers/shared";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { SupportSettingsClient } from "@/components/dashboard/customers/SupportSettingsClient";
import { TimezoneCard } from "@/components/dashboard/settings/TimezoneCard";
import { StorePoliciesCard } from "@/components/dashboard/settings/StorePoliciesCard";
import { LowStockDigestCard } from "@/components/dashboard/settings/LowStockDigestCard";

// Module 9.4 (SRS 3.9.1) - the tenant's support contact. tenant_owner / tenant_admin only.
export default async function SupportSettingsPage() {
  await guardCustomersPage(SUPPORT_SETTINGS_PATH);
  return (
    <SettingsShell title="Store and support" description="How customers reach you, plus store policies, timezone and the daily low-stock digest." showAppearance>
      <SupportSettingsClient />
      <StorePoliciesCard />
      <div className="grid gap-6 md:grid-cols-2">
        <TimezoneCard />
        <LowStockDigestCard />
      </div>
    </SettingsShell>
  );
}

export const metadata = { title: "Store and support settings | AgroSphere" };
