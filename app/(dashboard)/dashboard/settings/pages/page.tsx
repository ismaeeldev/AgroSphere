import { guardCmsPage } from "@/lib/cms/route-guard";
import { listPageConfigs } from "@/lib/cms/theme-service";
import { TOGGLEABLE_PAGE_KEYS, type ToggleablePageKey } from "@/lib/cms/shared";
import { SettingsTabs } from "@/components/dashboard/settings/SettingsTabs";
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
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Storefront settings</h1>
        <p className="text-sm text-muted-foreground">Choose which optional pages your storefront shows.</p>
      </div>
      <SettingsTabs showAppearance={await currentUserCanManageDashboardTheme()} />
      <PagesEditor initial={initial} />
    </div>
  );
}
