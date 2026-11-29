import { guardCmsPage } from "@/lib/cms/route-guard";
import { listPageConfigs } from "@/lib/cms/theme-service";
import { TOGGLEABLE_PAGE_KEYS, type ToggleablePageKey } from "@/lib/cms/shared";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { PagesEditor } from "@/components/dashboard/settings/PagesEditor";

// Module 9.6 (SRS 3.10.3) - Page Visibility. Exactly the four optional pages.
export default async function PagesPage() {
  const tenantId = await guardCmsPage();
  const configs = await listPageConfigs(tenantId);
  const initial = Object.fromEntries(
    TOGGLEABLE_PAGE_KEYS.map((k) => [k, configs.find((c) => c.pageKey === k)?.isEnabled ?? true])
  ) as Record<ToggleablePageKey, boolean>;
  return (
    <SettingsShell title="Page visibility" description="Choose which optional pages your storefront shows." showAppearance={await currentUserCanManageDashboardTheme()}>
    <PagesEditor initial={initial} />
    </SettingsShell>
  );
}

export const metadata = { title: "Pages settings | AgroSphere" };
