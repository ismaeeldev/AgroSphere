import { guardAppearancePage } from "@/lib/theme/dashboard-theme-route-guard";
import { getStorefrontTheme } from "@/lib/storefront/tenant-theme";
import { readDashboardThemeRow } from "@/lib/theme/dashboard-theme";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { AppearanceEditor } from "@/components/dashboard/settings/AppearanceEditor";

// Module 9.7 - Dashboard Appearance. tenant_owner / tenant_admin only.
export default async function AppearancePage() {
  const tenantId = await guardAppearancePage();
  const [saved, storefront] = await Promise.all([readDashboardThemeRow(tenantId), getStorefrontTheme(tenantId)]);
  return (
    <SettingsShell title="Dashboard appearance" description="Colors for the screens you and your team use to run the store." showAppearance>
    <AppearanceEditor
      initial={saved}
      storefront={{
        primaryColor: storefront.primaryColor,
        secondaryColor: storefront.secondaryColor,
        accentColor: storefront.accentColor,
      }}
    />
    </SettingsShell>
  );
}

export const metadata = { title: "Appearance settings | AgroSphere" };
