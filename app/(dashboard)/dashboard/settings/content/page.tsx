import { guardCmsPage } from "@/lib/cms/route-guard";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import { SettingsTabs } from "@/components/dashboard/settings/SettingsTabs";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { ContentEditor } from "@/components/dashboard/settings/ContentEditor";

// Module 9.6 (SRS 3.10.2) - Page & Section Content Editor.
export default async function ContentPage() {
  await guardCmsPage();
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Storefront settings</h1>
        <p className="text-sm text-muted-foreground">Edit the words and images on each storefront page, then preview and publish.</p>
      </div>
      <SettingsTabs showAppearance={await currentUserCanManageDashboardTheme()} />
      <ContentEditor iconNames={SECTION_ICON_NAMES} />
    </div>
  );
}
