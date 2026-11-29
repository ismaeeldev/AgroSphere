import { headers } from "next/headers";
import { guardCmsPage } from "@/lib/cms/route-guard";
import { listPageConfigs } from "@/lib/cms/theme-service";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import { SeoEditor } from "@/components/dashboard/settings/SeoEditor";

// Module 9.6 (SRS 3.10.4) - SEO / Metadata.
export default async function SeoPage() {
  const tenantId = await guardCmsPage();
  const configs = await listPageConfigs(tenantId);
  const host = (await headers()).get("host") ?? "";
  return (
    <SettingsShell title="Search and sharing" description="Search and social-sharing details for each page." showAppearance={await currentUserCanManageDashboardTheme()}>
    <SeoEditor initial={configs} domain={host} />
    </SettingsShell>
  );
}

export const metadata = { title: "SEO settings | AgroSphere" };
