import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { MarketingClient } from "@/components/platform/settings/MarketingClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner", "platform_staff"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Marketing site" description="Edit Home, Features, About and Security copy." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Marketing site" }]} />
      <SettingsNav current="/super-admin/settings/marketing" isOwner={isOwner} />
      <MarketingClient />
    </div>
  );
}

export const metadata = { title: "Marketing settings | AgroSphere" };
