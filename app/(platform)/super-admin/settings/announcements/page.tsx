import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { AnnouncementsClient } from "@/components/platform/settings/AnnouncementsClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner", "platform_staff"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Announcements" description="Platform-wide banners for tenant dashboards." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Announcements" }]} />
      <SettingsNav current="/super-admin/settings/announcements" isOwner={isOwner} />
      <AnnouncementsClient />
    </div>
  );
}

export const metadata = { title: "Announcements | AgroSphere" };
