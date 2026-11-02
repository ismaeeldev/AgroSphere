import { guardAppearancePage } from "@/lib/theme/dashboard-theme-route-guard";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { readDashboardThemeRow } from "@/lib/theme/dashboard-theme";
import { SettingsTabs } from "@/components/dashboard/settings/SettingsTabs";
import { AppearanceEditor } from "@/components/dashboard/settings/AppearanceEditor";

// Module 9.7 - Dashboard Appearance. tenant_owner / tenant_admin only.
export default async function AppearancePage() {
  const tenantId = await guardAppearancePage();
  const [saved, storefront] = await Promise.all([readDashboardThemeRow(tenantId), getStorefrontTheme(tenantId)]);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Dashboard appearance</h1>
        <p className="text-sm text-muted-foreground">Colors for the screens you and your team use to run the store.</p>
      </div>
      <SettingsTabs showAppearance />
      <AppearanceEditor
        initial={saved}
        storefront={{
          primaryColor: storefront.primaryColor,
          secondaryColor: storefront.secondaryColor,
          accentColor: storefront.accentColor,
        }}
      />
    </div>
  );
}
