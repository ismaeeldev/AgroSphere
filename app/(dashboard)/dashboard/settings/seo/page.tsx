import { headers } from "next/headers";
import { guardCmsPage } from "@/lib/cms/route-guard";
import { listPageConfigs } from "@/lib/cms/theme-service";
import { SettingsTabs } from "@/components/dashboard/settings/SettingsTabs";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { SeoEditor } from "@/components/dashboard/settings/SeoEditor";

// Module 9.6 (SRS 3.10.4) - SEO / Metadata.
export default async function SeoPage() {
  const tenantId = await guardCmsPage();
  const configs = await listPageConfigs(tenantId);
  const host = (await headers()).get("host") ?? "";
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Storefront settings</h1>
        <p className="text-sm text-muted-foreground">Search and social-sharing details for each page.</p>
      </div>
      <SettingsTabs showAppearance={await currentUserCanManageDashboardTheme()} />
      <SeoEditor initial={configs} domain={host} />
    </div>
  );
}
