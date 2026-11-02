import { guardCmsPage } from "@/lib/cms/route-guard";
import { readTheme } from "@/lib/cms/theme-service";
import { fontFamilyCss } from "@/lib/theme/fonts";
import { SettingsTabs } from "@/components/dashboard/settings/SettingsTabs";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { BrandingEditor } from "@/components/dashboard/settings/BrandingEditor";

// Module 9.6 (SRS 3.10.1) - Brand & Theme. tenant_owner / tenant_admin / content_manager only.
export default async function BrandingPage() {
  const tenantId = await guardCmsPage();
  const { theme } = await readTheme(tenantId);
  const fontFamilies = {
    "geist-sans": "var(--font-geist-sans), system-ui, sans-serif",
    inter: fontFamilyCss("inter") ?? "var(--font-inter)",
    lora: fontFamilyCss("lora") ?? "serif",
  };
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Storefront settings</h1>
        <p className="text-sm text-muted-foreground">Colors, typeface, logo and favicon for your storefront.</p>
      </div>
      <SettingsTabs showAppearance={await currentUserCanManageDashboardTheme()} />
      <BrandingEditor initial={theme} fontFamilies={fontFamilies} />
    </div>
  );
}
