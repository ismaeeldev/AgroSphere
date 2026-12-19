import { guardCmsPage } from "@/lib/cms/route-guard";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { liveEditorAvailableForTenant } from "@/lib/editor/access-server";
import { ContentEditor } from "@/components/dashboard/settings/ContentEditor";

// Module 9.6 (SRS 3.10.2) - Page & Section Content Editor.
export default async function ContentPage() {
  const tenantId = await guardCmsPage();
  return (
    <SettingsShell title="Page content" description="Edit the words and images on each storefront page, then preview and publish." showAppearance={await currentUserCanManageDashboardTheme()} liveEditor={await liveEditorAvailableForTenant(tenantId)}>
    <ContentEditor iconNames={SECTION_ICON_NAMES} />
    </SettingsShell>
  );
}

export const metadata = { title: "Content settings | AgroSphere" };
